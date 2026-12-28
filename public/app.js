import { CATEGORIES, LETTERS, MAX_ANSWER, MAX_NAME, MAX_NOTE, MAX_PLAYERS, MIN_PLAYERS, PASSWORD, REASONS, REVEAL, REACTIONS, SETTINGS, USERNAME, canContest, cleanName, countFilled, inDictionary, revealMs, stopRule } from "./shared/rules.js";
import { connect } from "./net.js";
import { CROWN, ICON, TINT, guy, logo } from "./art.js";
import { $, app, calm, clamp, count, esc, fitText, html, mount, replay, screen, shake, sync } from "./ui.js";
import { drawReveal, fontsReady, table } from "./reveal.js";
import { pose, react } from "./react.js";
import { socialKit } from "./social.js";
import { forget, statsScreens } from "./stats.js";
import { keepUpdated } from "./pwa.js";

let net = null;
let me = null;
let state = null;
let clockOffset = -Infinity; // ora serverului − ora telefonului
let draft = { seq: 0, answers: {}, at: {} }; // at: când s-a schimbat ultima dată fiecare răspuns, în ms de la începutul rundei
let finalSentFor = -1;
let saveTimer = null;

// Ce ține doar de acest telefon, nu de cameră.
let view = "home"; // ecranul dinaintea camerei: home, name, join, create, login, signup, profile, settings, password, stats, game, friends, find
let intent = null; // ce urmează după nume: { code } sau { create: true }
let creating = false;
let rules = Object.fromEntries(Object.entries(SETTINGS).map(([k, s]) => [k, s.default]));
let newRoom = false; // camera tocmai creată primește regulile alese la primul mesaj
let editing = false; // gazda schimbă regulile din lobby
let choosing = false; // jucătorul își schimbă personajul din lobby
let after = "standings"; // după prezentare: standings sau results
let seen = {}; // punctele văzute deja pe ecran la fiecare categorie, ca o corecție prin vot să pornească de la ele
let page = 0; // pagina de rezultate deschisă
let drawnSeq = -1; // runda a cărei extragere s-a încheiat pe acest telefon
let stoppedAt = 0;
let waitTimer = null;
let offline = false; // serverul nu răspunde; se vede doar când nu suntem deja într-o cameră

const serverNow = () => Date.now() + clockOffset;
const self = () => state.players.find((p) => p.id === me);
const isHost = () => state.host === me;
const onlineCount = () => state.players.filter((p) => p.online).length;
const isPlaying = () => state.phase === "playing" || state.phase === "grace";
const isLastRound = () => state.settings.rounds > 0 && state.round >= state.settings.rounds;
const catOf = (id) => CATEGORIES.find((c) => c.id === id) ?? { id, label: id, one: id };
const nameOf = (p) => (p.id === me ? "Tu" : esc(p.name));
const roundOf = () => `Runda ${state.round}${state.settings.rounds ? ` din ${state.settings.rounds}` : ""}`;
const secondsLeft = () => (state.deadline ? Math.max(0, (state.deadline - serverNow()) / 1000) : Infinity);
const mood = (svg, m) => { const c = `guy m-${m}`; if (svg.getAttribute("class") !== c) svg.setAttribute("class", c); };
/** „5 puncte”, „105 puncte”, dar „20 de puncte”. */
const points = (n) => (n === 0 || (n % 100 > 0 && n % 100 < 20) ? "puncte" : "de puncte");
const listNames = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} și ${names.at(-1)}`);

// ---------- memorie locală ----------

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { /* stocare blocată: jocul merge, dar fără reconectare după refresh */ }
  return value ?? null;
}

function getToken() {
  const existing = store("tomapan_token");
  if (existing) return existing;
  // crypto.randomUUID lipsește pe http:// în rețeaua locală
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  return store("tomapan_token", token);
}
const token = getToken();
let myName = store("tomapan_name") || "";
/** Înfățișarea invitatului, aleasă pe acest telefon; se trimite întreagă la intrare. */
let look = {};
try { look = JSON.parse(store("tomapan_look")) ?? {}; } catch { /* valoare stricată: alegem din nou */ }
const setLook = (change) => { look = { ...look, ...change }; store("tomapan_look", JSON.stringify(look)); };

// ---------- contul ----------

/** Profilul celui autentificat sau null pentru invitat. Sesiunea stă într-un cookie HttpOnly, pe care pagina nu îl vede. */
let user = null;
async function api(method, path, body) {
  let res, data;
  try {
    res = await fetch(`/api/account${path}`, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout?.(8000) });
    data = await res.json();
  } catch {
    throw new Error("Nu ajung la server. Verifică internetul.");
  }
  if (!res.ok) {
    if (res.status === 401 && user) { user = null; social.account(); if (!net) show("login"); }
    throw Object.assign(new Error(data.error), { status: res.status });
  }
  if ("user" in data) { user = data.user; social.account(); }
  return data;
}
/** Prietenii, prezența și invitațiile. Jocul merge și fără ele. */
const social = socialKit({
  api, show, user: () => user, top, greet, pager, note, ask,
  room: () => state && { code: state.code, playing: !["lobby", "finished"].includes(state.phase), users: state.players.map((p) => p.user) },
  inviteTo: (id) => state?.phase === "lobby" && net?.send({ t: "invite", user: id }),
  enterRoom: (code) => { screen().el.inert = true; net?.send({ t: "leave" }); reset(); intent = null; enter(code); },
});
/** Întreabă serverul cine suntem. Fără conturi se joacă în continuare ca invitat; fără server, deloc. */
const probe = () => api("GET", "").then(() => { offline = false; }, (e) => { offline = e.status === undefined; });
const loaded = probe();
addEventListener("offline", () => { offline = true; route(); });
addEventListener("online", () => probe().then(route));
const updates = keepUpdated(() => !net && view === "home" && !$("dialog[open]"));

/** Cu ce intră în cameră: profilul contului sau numele și personajul de pe acest telefon. */
const myself = () => user ?? { name: myName, char: look.char };

// ---------- anunțuri și întrebări ----------

let lost = false;
let noteText = "";
let noteTimer = null;
function showNote() {
  const el = $("#note");
  const text = lost ? "Conexiune pierdută. Mă reconectez…" : noteText;
  if (text && el.textContent !== text) el.textContent = text;
  el.classList.toggle("on", Boolean(text));
  el.classList.toggle("lost", lost);
}
function note(text) {
  noteText = text;
  clearTimeout(noteTimer);
  if (text) noteTimer = setTimeout(() => note(""), 4500);
  showNote();
}

function ask(question, yes, action) {
  const box = $("#ask");
  $("#question").textContent = question;
  $("#confirm").textContent = yes;
  box.returnValue = "";
  box.onclose = () => { if (box.returnValue === "yes") action(); };
  box.showModal();
}

/** De ce e greșit un răspuns din dicționar? Jocul merge mai departe în spate, iar alegerea ajunge doar la administrator. */
function report({ cat, of }) {
  const box = $("#report"), c = state.results.cells[cat][of];
  $("p", box).textContent = `Ce e greșit la „${written(c)}”?`;
  $("small", box).textContent = `${catOf(cat).label}, în dicționar: ${c.name}. Punctele din partidă nu se schimbă.`;
  $("form", box).innerHTML = `${Object.entries(REASONS).map(([id, text]) => `<button value="${id}"${id === "other" ? ' type="button"' : ""}>${text}</button>`).join("")}<button value="">Renunță</button>`;
  // „Alt motiv” cere întâi o explicație, care poate rămâne goală.
  $("[type=button]", box).onclick = () => {
    $("form", box).innerHTML = `<textarea rows="3" maxlength="${MAX_NOTE}" enterkeyhint="send" aria-label="Explicație, opțional" placeholder="Spune pe scurt ce e greșit (opțional)"></textarea><button value="">Renunță</button><button value="other">Trimite</button>`;
    const field = $("textarea", box);
    field.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); $("[value=other]", box).click(); } };
    field.focus();
  };
  box.returnValue = "";
  box.onclose = () => { if (box.returnValue) send("report", { cat, of, reason: box.returnValue, note: $("textarea", box)?.value }); };
  box.showModal();
}
const REPORTED = {
  saved: "Mulțumim! Raportul a fost trimis.", known: "Ai raportat deja acest răspuns.",
  limit: "Ai trimis multe rapoarte. Încearcă mai târziu.", failed: "Raportul nu a fost salvat. Încearcă din nou.",
};

app.addEventListener("click", (e) => {
  if (e.target.closest(".exit")) ask("Ieși din cameră?", "Ies", exitRoom);
  if (e.target.closest(".about")) $("#about").showModal();
  const go = e.target.closest("[data-view]");
  if (go) show(go.dataset.view);
});

// ---------- intrare și ieșire ----------

/** Anunțul vechi nu trece pe ecranul următor; cine are ceva de spus o face după `show`. */
function show(name) { view = name; note(""); route(); updates.apply(); }

/** Fără nume nu se intră nicăieri: îl cerem o singură dată, apoi continuăm. */
async function begin(next) {
  intent = next;
  await loaded;
  if (!myself().name) return show("name");
  if (next.create) return show("create");
  enter(next.code);
}

function reset() {
  net?.close();
  net = me = state = null;
  draft = { seq: 0, answers: {}, at: {} };
  seen = {};
  finalSentFor = drawnSeq = -1;
  newRoom = editing = choosing = lost = false;
  after = "standings";
  page = 0;
  clearTimeout(saveTimer);
  saveTimer = null;
  clearTimeout(waitTimer);
  waitTimer = null;
  if ($("#ask").open) $("#ask").close();
  $("#report").close();
  social.leftRoom();
  updates.check();
  store("tomapan_room", "");
  history.replaceState({}, "", location.pathname);
}

function exitRoom() {
  net?.send({ t: "leave" });
  reset();
  intent = null;
  note("");
  show("home");
}

function enter(code) {
  history.replaceState({}, "", `?room=${code}`);
  net?.close();
  net = connect({
    path: `/api/rooms/${code}/ws`, hello: { t: "join", token, name: myself().name, look: user ? { char: user.char } : look },
    onMessage,
    onOnline: (ok) => {
      lost = !ok && Boolean(state);
      showNote();
      if (ok) offline = false;
      else if (!state) { offline = true; route(); }
    },
    onClosed: (reason) => {
      const inside = Boolean(state);
      reset();
      intent = { code };
      show(inside ? "home" : "join");
      note(reason || "Conexiunea s-a închis.");
    },
  });
  route();
}

async function openRoom() {
  if (creating) return;
  creating = true;
  screen().update?.();
  try {
    const res = await fetch("/api/rooms", { method: "POST" });
    if (!res.ok) throw new Error();
    const { code } = await res.json();
    newRoom = true;
    enter(code);
  } catch {
    note("Nu am putut crea camera. Verifică internetul și încearcă din nou.");
  } finally {
    creating = false;
    screen().update?.();
  }
}

// ---------- mesaje ----------

function onMessage(msg) {
  if (msg.t === "error") return note(msg.message);
  if (msg.t === "welcome") {
    me = msg.id;
    finalSentFor = -1;
    clockOffset = -Infinity;
    // Aceeași rundă: ce e pe ecran e mai nou decât ce a apucat să ajungă la server.
    if (draft.seq === msg.seq) sendAnswers();
    else draft = { seq: msg.seq, answers: msg.answers, at: {} };
    return;
  }
  if (msg.t === "react") return screen().el.react?.(msg);
  if (msg.t === "invited") return social.invited(msg);
  if (msg.t === "reported") return note(REPORTED[msg.state]);
  if (msg.t !== "state") return;
  const before = state;
  state = msg;
  // Mesajul care a călătorit cel mai puțin dă ora cea mai exactă; așa nici animațiile nu tresar la fiecare mesaj.
  clockOffset = Math.max(clockOffset, msg.now - Date.now());
  if (draft.seq !== msg.seq) draft = { seq: msg.seq, answers: {}, at: {} };
  if (before?.seq !== msg.seq) { after = "standings"; page = 0; seen = {}; }
  // Doar la prima intrare: după refresh, personajul din cameră poate fi altul pentru că așa a ales.
  if (!before && msg.phase === "lobby" && msg.code !== store("tomapan_room") && myself().char != null && self().char !== myself().char) note("Personajul tău e deja luat. Atinge-l pe cel primit ca să alegi altul.");
  if (before && before.phase !== msg.phase) { note(""); social.closeSheet(); }
  if (before && (before.phase !== msg.phase || (msg.vote && !before.vote))) $("#report").close(); // votul are doar 15 secunde
  if (before && before.host !== me && msg.host === me) note("Acum ești gazda camerei.");
  store("tomapan_room", msg.code);
  if (newRoom && msg.phase === "lobby" && isHost()) {
    newRoom = false;
    send("settings", { settings: rules });
  }
  if (msg.phase === "collecting" && self()?.inRound && finalSentFor !== msg.seq && sendAnswers({ final: true })) finalSentFor = msg.seq;
  if (before?.phase === "playing" && !before.stoppedBy && msg.stoppedBy === me) stoppedAt = Date.now();
  route();
  social.drawKnock();
}

function sendAnswers(extra) {
  clearTimeout(saveTimer);
  saveTimer = null;
  return net?.send({ t: "answers", seq: draft.seq, answers: draft.answers, at: draft.at, ...extra });
}

const send = (t, extra) => {
  if (!net?.send({ t, seq: state.seq, ...extra })) note("Nu ești conectat. Încearcă din nou imediat.");
};

document.addEventListener("visibilitychange", () => { if (document.hidden && saveTimer) sendAnswers(); });

// ---------- ce ecran se vede ----------

function open(name, key = "", cut = false) {
  const id = `${name}:${key}`;
  if (screen()?.id === id) screen().update?.();
  else mount(id, name, screens[name], cut);
}

function route() {
  if (offline && !state && (net || view === "home")) return open("offline");
  if (!net) return open(view);
  if (!state) {
    if (screen()?.name === "offline") return open("wait");
    // Conectarea durează de obicei o clipă; ecranul de așteptare apare doar dacă întârzie.
    waitTimer ??= setTimeout(() => { if (net && !state) open("wait"); }, 600);
    return;
  }
  clearTimeout(waitTimer);
  const { phase, seq } = state;
  const now = screen();
  if (phase === "lobby") {
    editing &&= isHost();
    return editing ? open("create", "room") : choosing ? open("name", "room") : open("lobby", state.code);
  }
  editing = choosing = false;
  if (phase === "starting" || (phase === "playing" && drawnSeq !== seq && state.startedAt > serverNow())) return open("draw", seq);
  if (isPlaying() || phase === "collecting") return open("round", seq, now?.name === "draw");
  if (phase === "finished") return open("podium", seq);
  // Cine a apăsat STOP vede întâi lovitura, apoi rezultatele.
  const slam = stoppedAt + 800 - Date.now();
  if (now?.name === "round" && slam > 0) return void setTimeout(() => state && route(), slam);
  if (now?.name === "vote" && !now.done) return now.update();
  if (state.vote) return open("vote", `${seq}:${state.vote.n}`);
  if (state.reveal) return open("reveal", seq);
  open(after, seq);
}

// ---------- bucăți comune ----------

function top(title, back, extra = "") { return `<header class="top"><button ${back} aria-label="Înapoi">${ICON.back}</button><h1>${title}</h1>${extra}</header>`; }
const EXIT = `<button class="exit" type="button" aria-label="Ieși din cameră">${ICON.exit}</button>`;

/** Pagini orizontale cu file: se trec cu degetul sau din file. `onTurn(i)` se cheamă și la prima așezare. */
function pager(ctx, start, onTurn) {
  const area = ctx.$(".view"), track = ctx.$(".track"), tabs = ctx.$$(".tabs button");
  let at = start;
  const turn = (i, instant) => {
    at = clamp(i, 0, tabs.length - 1);
    if (instant) track.style.transition = "none";
    track.style.transform = `translateX(${-100 * at}%)`;
    if (instant) { void track.offsetWidth; track.style.transition = ""; }
    tabs.forEach((t, k) => t.setAttribute("aria-current", k === at));
    [...track.children].forEach((s, k) => { s.inert = k !== at; });
    onTurn(at);
  };
  turn(start, true);
  let sx = null, sy = 0;
  area.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  area.addEventListener("touchend", (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) turn(at + (dx < 0 ? 1 : -1));
  });
  ctx.on("click", "[data-i]", (b) => turn(Number(b.dataset.i)));
}

/** Fiecare personaj are gestul lui; atins din nou, trece la următorul. */
const GESTURES = [
  { mood: "shout", ms: 620, frames: [{ transform: "none" }, { transform: "scale(1.12,.84)", offset: 0.15 }, { transform: "translateY(-42%) scale(.94,1.1)", offset: 0.45 }, { transform: "scale(1.1,.88)", offset: 0.78 }, { transform: "none" }] },
  { mood: "win", ms: 760, frames: [{ transform: "none" }, { transform: "scale(1.1,.86)", offset: 0.15 }, { transform: "translateY(-30%) rotate(180deg)", offset: 0.5 }, { transform: "translateY(0) rotate(360deg) scale(1.08,.9)", offset: 0.85 }, { transform: "rotate(360deg)" }] },
  { mood: "worry", ms: 700, frames: [0, -13, 12, -9, 7, -3, 0].map((r) => ({ transform: `rotate(${r}deg)` })) },
  { mood: "happy", ms: 720, frames: [{ transform: "none" }, { transform: "scale(1.22,.5)", offset: 0.3 }, { transform: "scale(1.2,.54)", offset: 0.55 }, { transform: "scale(.88,1.18)", offset: 0.75 }, { transform: "none" }] },
  { mood: "shout", ms: 700, frames: [{ transform: "none" }, { transform: "scaleX(-1)", offset: 0.35 }, { transform: "scaleX(-1) translateY(-8%)", offset: 0.6 }, { transform: "none" }] },
  { mood: "win", ms: 860, frames: [0, -22, 0, -15, 0, -7, 0].map((y, i) => ({ transform: `translateY(${y}%) rotate(${i % 4 === 1 ? -7 : i % 4 === 3 ? 7 : 0}deg)` })) },
];
function greet(ctx, button, char, rest) {
  button.taps = (button.taps ?? -1) + 1;
  const { frames, ms, mood: face } = GESTURES[(char + button.taps) % GESTURES.length], svg = $(".guy", button);
  svg.style.transformOrigin = "50% 100%";
  if (!calm) svg.animate(frames, { duration: ms, easing: "cubic-bezier(.3,0,.3,1)" });
  mood(svg, face);
  clearTimeout(button.calmDown);
  button.calmDown = ctx.after(ms + 250, () => mood(svg, rest));
}
/** Privirea personajului, în procente din cât se pot mișca pupilele. */
function glance(svg, x, y) { svg.style.setProperty("--lx", `${x * 4}px`); svg.style.setProperty("--ly", `${y * 4}px`); }

/** Personajul mare urmărește degetul. */
function follow(ctx, hero) {
  ctx.el.addEventListener("pointermove", (e) => {
    const a = hero.getBoundingClientRect();
    glance(hero, clamp((e.clientX - a.left - a.width / 2) / a.width, -1, 1), clamp((e.clientY - a.top - a.height / 2) / a.height, -1, 1));
  });
}
/** Schimbă personajul mare; cel nou intră din partea din care a fost ales. */
function swap(hero, char, from) {
  hero.innerHTML = guy(char, "happy");
  hero.style.setProperty("--t", TINT[char]);
  if (from && !calm) hero.firstElementChild.animate([{ transform: `translateX(${from * 60}%) scale(.8)`, opacity: 0 }, { transform: "translateX(-4%) scale(1.04,.97)", opacity: 1, offset: 0.65 }, { transform: "none" }], { duration: 320, easing: "ease-out" });
}

/**
 * Ecranele cu parolă. Personajul păzește intrarea: citește ce scrii, închide ochii la parolă și spune ce nu a mers.
 * `blame` leagă un răspuns al serverului de câmpul vinovat.
 */
function gate(ctx, { title, back, side = "", char, pick, hello, fields, go, blame = {}, submit, cheer }) {
  ctx.el.classList.add("gate");
  ctx.el.innerHTML = `${top(title, `data-view="${back}"`, side)}<form novalidate><p class="say" id="say" role="status">${hello}</p>
    <div class="door"><button class="hero" type="button" aria-label="Salută personajul"></button>${pick ? `<button type="button" data-step="-1" aria-label="Personajul anterior">${ICON.back}</button><button type="button" data-step="1" aria-label="Personajul următor">${ICON.next}</button>` : ""}</div>
    <div class="fields">${user ? `<input hidden name="username" autocomplete="username" value="${esc(user.username)}" />` : ""}${fields.map((f) => `<div class="field"><label for="${f.id}">${f.label}</label><input id="${f.id}" name="${f.id}" type="${f.secret ? "password" : "text"}" autocomplete="${f.auto}" maxlength="${f.secret ? PASSWORD.max : 20}" aria-describedby="say" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" />${f.secret ? `<button type="button" class="peep" aria-pressed="false" aria-label="Arată: ${f.label}">Arată</button>` : ""}</div>`).join("")}</div><div class="bar"><button>${go}</button></div></form>`;
  const hero = ctx.$(".hero"), say = ctx.$(".say"), button = ctx.$(".bar button"), inputs = fields.map((f) => ctx.$(`#${f.id}`));
  let busy = false;
  const face = () => {
    const i = inputs.indexOf(document.activeElement), hidden = inputs[i]?.type === "password";
    mood($(".guy", hero), hidden ? "shy" : "happy");
    if (i >= 0 && !hidden) glance(hero, clamp(inputs[i].value.length / 8 - 1, -1, 1), 1);
  };
  const talk = (text, bad = false) => { say.textContent = text; ctx.el.classList.toggle("bad", bad); };
  const refuse = (text, i) => {
    talk(text, true);
    inputs.forEach((x, k) => x.setAttribute("aria-invalid", k === i));
    if (i != null) { inputs[i].focus(); inputs[i].select(); shake(inputs[i].parentNode); }
    const svg = $(".guy", hero);
    mood(svg, "worry");
    svg.style.transformOrigin = "50% 100%";
    if (!calm) svg.animate([0, -11, 10, -9, 7, -3, 0].map((r) => ({ transform: `translateX(${r}%) rotate(${r / 2}deg)` })), { duration: 620, easing: "ease-in-out" });
  };
  swap(hero, char);
  follow(ctx, hero);
  ctx.on("click", ".hero", () => greet(ctx, hero, char, "happy"));
  ctx.on("click", "[data-step]", (b) => {
    const d = Number(b.dataset.step);
    swap(hero, char = (char + d + MAX_PLAYERS) % MAX_PLAYERS, d);
  });
  ctx.on("focusin", ".field input", (i) => { if (!ctx.el.classList.contains("bad")) talk(fields[inputs.indexOf(i)].hint); face(); });
  ctx.on("focusout", ".field input", () => ctx.after(0, () => { if (!busy && !ctx.el.classList.contains("bad")) face(); }));
  ctx.on("input", ".field input", (i) => {
    inputs.forEach((x) => x.removeAttribute("aria-invalid"));
    talk(fields[inputs.indexOf(i)].hint);
    face();
  });
  // Fără asta, atingerea butonului ar închide tastatura înainte să se vadă parola.
  ctx.on("pointerdown", ".peep", (_, e) => e.preventDefault());
  ctx.on("click", ".peep", (b) => {
    const input = b.previousElementSibling, open = input.type === "password";
    input.type = open ? "text" : "password";
    b.textContent = open ? "Ascunde" : "Arată";
    b.setAttribute("aria-pressed", open);
    face();
  });
  ctx.on("submit", "form", async (_, e) => {
    e.preventDefault();
    if (busy) return;
    const values = inputs.map((x, i) => (fields[i].secret ? x.value : x.value.trim()));
    for (const [i, f] of fields.entries()) {
      const wrong = values[i] ? f.check?.(values[i], values) : f.empty;
      if (wrong) return refuse(wrong, i);
    }
    busy = button.disabled = true;
    try {
      await submit(values, char);
      if (screen().el !== ctx.el) return;
      document.activeElement?.blur?.();
      cheer();
    } catch (e) {
      if (screen().el === ctx.el) refuse(e.message, blame[e.status]);
      else note(e.message);
    } finally {
      busy = button.disabled = false;
    }
  });
}
/** Reușita ocupă tot ecranul o clipă, ca verdictul de la vot. */
function welcome(ctx, title) {
  const box = html(`<div class="verdict won" role="status"><h1>${title}</h1><div class="jury"><div>${guy(user.char, "win")}<span>${esc(user.name)}</span></div></div></div>`);
  ctx.el.replaceChildren(box);
  fitText($("h1", box), Math.round(clamp(ctx.el.clientWidth * 0.19, 44, 78)), 30, () => ctx.el.clientWidth - 32);
  if (!calm) {
    shake(box, true);
    const svg = $(".guy", box);
    svg.style.transformOrigin = "50% 100%";
    svg.animate(GESTURES[5].frames, { duration: 1000, delay: 200, easing: "ease-in-out" });
  }
  ctx.after(1500, () => (intent ? begin(intent) : show("home")));
}
const shortPassword = (v) => (v.length < PASSWORD.min ? `Parola are cel puțin ${PASSWORD.min} caractere.` : "");

const OPTION = {
  rounds: { name: "Runde", big: (v) => v || "∞", text: (v) => (v ? `${v} runde` : "runde nelimitate") },
  seconds: { name: "Secunde pe rundă", big: (v) => v || "∞", text: (v) => (v ? `${v} de secunde` : "fără limită de timp") },
  grace: { name: "Secunde după STOP", big: (v) => v, text: (v) => (v ? `${v} secunde după STOP` : "fără timp după STOP") },
  difficulty: { name: "Litere", big: (v) => (v === "normal" ? "Normal" : "Dificil"), text: (v) => (v === "normal" ? "litere normale" : "și litere dificile") },
};

const VERDICT = {
  valid: (c) => (c.name && c.name.toLowerCase() !== c.value.trim().toLowerCase() ? `Corect: ${c.name}` : "Corect"),
  corrected: (c) => `Corectat: ${c.name}`,
  unknown: () => "Nu e în dicționar",
  invalid: () => `Nu se potrivește la ${state.results.letter}`,
  empty: () => "Fără răspuns",
};
const verdict = (c) => (c.voted === false ? "Respins prin vot" : c.voted || c.agreed ? "Acceptat prin vot" : VERDICT[c.status](c));
const WHY = { 20: "singurul corect", 10: "diferit de ceilalți", 5: "la fel cu altcineva" };
const written = (c) => c.value.trim();
/** Forma pe care o judecă dicționarul: cea corectată, dacă a fost corectată. */
const judged = (c) => (c.status === "corrected" ? c.name : written(c));
/** Contestația care hotărăște celula: una despre „Alba Iullia” nu privește și „Alba Iulia”. */
const contestOf = (cat, c) => canContest(c) && state.contests.find((x) => x.cat === cat && x.id === c.id);
/** Ce se poate face cu un răspuns prezentat: cel din dicționar se raportează, corectura și cel necunoscut se pun la vot. */
function actionOn(cat, of, c) {
  if (inDictionary(c)) return `<button class="flag" data-cat="${cat}" data-of="${of}">Raportează răspunsul</button>`;
  const contest = contestOf(cat, c);
  if (contest) return `<i>${contest.result ? `${contest.result.yes} la ${contest.result.no}` : "La rând"}</i>`;
  if (!canContest(c) || !state.results.players.some((p) => p.id === me)) return "";
  return `<button class="contest" data-cat="${cat}" data-id="${esc(c.id)}">${c.points ? "Contestă" : "La vot"}</button>`;
}
/** Un rând de atins și ce iese de sub el. */
const drawer = (label, text, side) => `<button class="pick" aria-expanded="false" aria-label="${esc(label)}"></button><div class="more"><span>${esc(text)}</span>${side}</div>`;
const confirmed = (c) => `Confirmat de dicționar${c.name.toLowerCase() === written(c).toLowerCase() ? "" : `: ${c.name}`}`;
/** Atingerea unui rând îi arată detaliile și le ascunde pe ale celorlalte. */
function toggleRow(li, e) {
  if (e.target.closest(".more button")) return;
  for (const x of li.parentElement.children) {
    const on = x === li && !x.classList.contains("on");
    x.classList.toggle("on", on);
    $(".pick", x)?.setAttribute("aria-expanded", on);
  }
}

// ---------- ecrane ----------

const screens = {
  ...social.screens,
  ...statsScreens({ api, show, user: () => user, top, greet, pager, play: () => begin({ create: true }) }),

  home(ctx) {
    const crowd = [5, 7, 3, 8, 6, 1, 4, 9, 0, 2];
    ctx.el.innerHTML = `<button class="about" type="button">Despre joc</button><button class="tag"></button>${logo()}<div class="belt" aria-hidden="true"><div>${[0, 1].map(() => CATEGORIES.map((c) => `<span>${ICON[c.id]}${c.label}</span>`).join("")).join("")}</div></div>
      <div class="crowd" aria-hidden="true">${crowd.map((c, i) => `<button tabindex="-1" data-c="${c}" style="--i:${i}">${guy(c, i % 3 ? "happy" : "calm")}</button>`).join("")}</div><div class="bar split"><button class="new">Creează cameră</button><button data-view="join">Intră</button></div>`;
    const tag = ctx.$(".tag");
    const paint = () => {
      const { name, char } = myself();
      tag.innerHTML = `${guy(char ?? 6, "happy")}<span>${name ? `<b>${esc(name)}</b>` : ""}${user ? `<small class="${social.summary() ? "news" : ""}">${social.summary() || "Profilul tău"}</small>` : "<small class=\"in\">Intră în cont</small>"}</span>`;
      tag.style.setProperty("--t", TINT[char ?? 6]);
    };
    paint();
    ctx.on("click", ".tag", async () => { intent = null; await loaded; show(user ? "profile" : "login"); });
    ctx.on("click", ".new", () => begin({ create: true }));
    const mates = ctx.$$(".crowd button"), rest = (b) => (mates.indexOf(b) % 3 ? "happy" : "calm");
    const free = (b) => { const svg = $(".guy", b); svg.style.removeProperty("--lx"); svg.style.removeProperty("--ly"); };
    ctx.on("click", ".crowd button", (b) => {
      greet(ctx, b, Number(b.dataset.c), rest(b));
      // Ceilalți se uită la cel atins, iar vecinii tresar.
      const a = b.getBoundingClientRect();
      for (const m of mates) {
        if (m === b) continue;
        const r = m.getBoundingClientRect(), dx = a.left - r.left, dy = a.top - r.top, d = Math.hypot(dx, dy) || 1;
        glance($(".guy", m), dx / d, dy / d);
        clearTimeout(m.free);
        m.free = ctx.after(1100, () => free(m));
        if (d < a.width * 1.25 && !calm) $(".guy", m).animate([{ transform: "none" }, { transform: `translateX(${-7 * Math.sign(dx)}%) rotate(${-5 * Math.sign(dx)}deg)` }, { transform: "none" }], { duration: 420, delay: 90, easing: "ease-out" });
      }
    });
    // Din când în când, un singur personaj face ceva mic: privește în altă parte, clipește fericit sau saltă.
    const idle = () => ctx.after(1500 + Math.random() * 1700, () => {
      const b = mates[Math.floor(Math.random() * mates.length)], svg = $(".guy", b), what = Math.floor(Math.random() * 3);
      if (what === 0) { glance(svg, Math.random() < 0.5 ? -1 : 1, Math.random() - 0.5); clearTimeout(b.free); b.free = ctx.after(1000, () => free(b)); }
      else if (what === 1) { mood(svg, "win"); clearTimeout(b.calmDown); b.calmDown = ctx.after(900, () => mood(svg, rest(b))); }
      else svg.animate([{ transform: "none" }, { transform: "scale(1.04,.95)" }, { transform: "translateY(-9%)" }, { transform: "none" }], { duration: 520, easing: "ease-in-out" });
      idle();
    });
    if (!calm) idle();
    const look = (e) => {
      const a = app.getBoundingClientRect();
      ctx.el.style.setProperty("--lx", `${clamp(((e.clientX - a.left) / a.width - 0.5) * 9, -4, 4)}px`);
      ctx.el.style.setProperty("--ly", `${clamp(((e.clientY - a.top) / a.height - 0.5) * 9, -4, 4)}px`);
    };
    ctx.el.addEventListener("pointermove", look);
    ctx.el.addEventListener("pointerdown", look);
    return paint;
  },

  login(ctx) {
    gate(ctx, {
      title: "Intră în cont", back: intent ? "name" : "home", side: '<button class="chip" data-view="signup">Cont nou</button>',
      char: look.char ?? 6, hello: "Cine bate la ușă?", go: "Intră", blame: { 401: 1 },
      fields: [
        { id: "username", label: "Username", auto: "username", hint: "Username-ul, nu numele din joc.", empty: "Scrie username-ul." },
        { id: "password", label: "Parola", secret: true, auto: "current-password", hint: "Nu mă uit.", empty: "Scrie și parola." },
      ],
      submit: ([username, password]) => api("POST", "/login", { username, password }),
      cheer: () => welcome(ctx, "Salut!"),
    });
    ctx.$(".fields").after(html('<button class="guest" type="button" data-view="name">Joc fără cont</button>'));
  },

  signup(ctx) {
    gate(ctx, {
      title: "Cont nou", back: intent ? "name" : "home", side: '<button class="chip" data-view="login">Am cont</button>',
      char: look.char ?? Math.floor(Math.random() * MAX_PLAYERS), pick: true, hello: "Alege-ți personajul.", go: "Creează contul", blame: { 409: 0 },
      fields: [
        { id: "username", label: "Username", auto: "username", hint: "Cu el intri în cont. Numele din joc îl schimbi oricând.", empty: "Alege un username.",
          check: (v) => (USERNAME.test(v) ? "" : "3–20 de caractere: litere fără diacritice, cifre, punct, cratimă sau _.") },
        { id: "password", label: "Parola", secret: true, auto: "new-password", hint: `Minim ${PASSWORD.min} caractere. Nu cerem email, deci ține-o minte.`, empty: "Alege o parolă.",
          check: (v, [username]) => shortPassword(v) || (v.toLowerCase() === username.toLowerCase() ? "Parola nu poate fi la fel ca username-ul." : "") },
      ],
      submit: ([username, password], char) => api("POST", "/signup", { username, password, char, name: myName }),
      cheer: () => welcome(ctx, "Bun venit!"),
    });
  },

  password(ctx) {
    gate(ctx, {
      title: "Schimbă parola", back: "settings", char: user.char, hello: "Celelalte dispozitive vor ieși din cont.", go: "Schimbă parola", blame: { 403: 0, 400: 1 },
      fields: [
        { id: "current", label: "Parola actuală", secret: true, auto: "current-password", hint: "Cea cu care intri acum.", empty: "Scrie parola actuală." },
        { id: "next", label: "Parola nouă", secret: true, auto: "new-password", hint: `Minim ${PASSWORD.min} caractere.`, empty: "Scrie parola nouă.", check: shortPassword },
      ],
      submit: ([current, next]) => api("POST", "/password", { current, next }),
      cheer: () => { show("settings"); note("Parola e schimbată. Celelalte dispozitive au ieșit din cont."); },
    });
  },

  profile(ctx) {
    forget();
    const { name, username, char, createdAt } = user, day = new Date(createdAt).toLocaleDateString("ro", { day: "numeric", month: "long", year: "numeric" });
    ctx.el.innerHTML = `${top("Profilul tău", 'data-view="home"', `<button class="gear" data-view="settings" aria-label="Setări">${ICON.gear}</button>`)}<div class="card" style="--t:${TINT[char]}"><h2>${esc(name)}</h2><button class="hero" type="button" aria-label="Salută personajul"></button><p><b>@${esc(username)}</b><span>din ${day}</span></p></div>
      <button class="gang" data-view="friends"></button><div class="bar split"><button data-view="stats">Statistici</button><button class="edit">Editează</button></div>`;
    fitText(ctx.$("h2"), Math.round(clamp(ctx.el.clientWidth * 0.16, 40, 64)), 26, () => ctx.$("h2").clientWidth);
    const hero = ctx.$(".hero");
    swap(hero, char);
    follow(ctx, hero);
    ctx.on("click", ".hero", () => greet(ctx, hero, char, "happy"));
    const gang = ctx.$(".gang");
    let drawn = null;
    const paint = () => {
      const near = social.online().slice(0, 3), str = `<span>Prieteni<small>${social.summary() || "Caută, adaugă, cheamă la joc"}</small></span><i>${near.map((p) => guy(p.char, "happy")).join("")}</i>${ICON.next}`;
      if (drawn !== str) gang.innerHTML = drawn = str;
    };
    ctx.on("click", ".edit", () => { intent = null; show("name"); });
    paint();
    return paint;
  },

  /** Numele și personajul: ale invitatului, înainte de cameră, sau ale contului. Din lobby, doar personajul, cu cele ocupate marcate. */
  name(ctx) {
    const live = Boolean(state), account = !live && user, next = live ? "Gata" : intent?.code ? `Intră în ${esc(intent.code)}` : intent?.create ? "Continuă" : "Salvează";
    let char = live ? self().char : myself().char ?? Math.floor(Math.random() * MAX_PLAYERS);
    ctx.el.innerHTML = `${top(live ? (user ? "În camera asta" : "Personajul tău") : account ? "Editează profilul" : "Jucătorul tău", live ? 'class="done" type="button"' : `data-view="${account ? "profile" : "home"}"`, live || account ? "" : '<button class="chip" data-view="login">Cont</button>')}<form>${live ? "" : `<label class="sr" for="name">Numele pe care îl văd ceilalți</label><input id="name" maxlength="${MAX_NAME}" value="${esc(myself().name)}" placeholder="Numele tău" autocomplete="nickname" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" />`}<button class="hero" type="button" aria-label="Salută personajul"></button><div class="cast" role="radiogroup" aria-label="Personajul tău">${TINT.map((tint, c) => `<button type="button" role="radio" data-c="${c}" style="--t:${tint}" aria-label="Personajul ${c + 1}">${guy(c, "happy")}<small>luat</small></button>`).join("")}</div><div class="bar"><button>${next}</button></div></form>`;
    const input = ctx.$("input"), button = ctx.$(".bar button"), hero = ctx.$(".hero"), cast = ctx.$$(".cast button");
    let drawn = -1;
    const check = () => { button.disabled = Boolean(input) && !input.value.trim(); };
    const paint = () => {
      if (live) char = self()?.char ?? char;
      cast.forEach((b, c) => {
        b.setAttribute("aria-checked", c === char);
        b.disabled = live && state.players.some((p) => p.id !== me && p.char === c);
      });
      if (drawn === char) return;
      swap(hero, char, drawn >= 0 && Math.sign(char - drawn));
      drawn = char;
    };
    ctx.on("click", ".hero", () => greet(ctx, hero, char, "happy"));
    ctx.on("click", ".cast button", (b) => {
      const c = Number(b.dataset.c);
      if (c === char) return greet(ctx, hero, char, "happy");
      // Cu cont, alegerea din cameră e temporară; personajul preferat se schimbă doar din profil.
      if (!user) setLook({ char: c });
      if (live) return send("look", { look: { char: c } });
      char = c;
      paint();
      mood($(".guy", hero), "win");
      ctx.after(700, () => mood($(".guy", hero), "happy"));
    });
    follow(ctx, hero); // și, cât scrii, se uită la nume
    const done = () => { choosing = false; route(); };
    ctx.on("click", ".done", done);
    ctx.on("input", "input", () => { check(); glance(hero, clamp(input.value.length / 8 - 1, -1, 1), -1); });
    check();
    paint();
    ctx.on("submit", "form", async (_, e) => {
      e.preventDefault();
      if (live) return done();
      const name = cleanName(input.value);
      if (!name || button.disabled) return;
      if (account) {
        button.disabled = true;
        try {
          await api("PATCH", "", { name, char });
          show("profile");
          note("Profil salvat.");
        } catch (e) { note(e.message); check(); }
        return;
      }
      myName = store("tomapan_name", name);
      setLook({ char });
      if (intent) begin(intent); else show("home");
    });
    return paint;
  },

  join(ctx) {
    ctx.el.innerHTML = `${top("Intră în joc", 'data-view="home"')}<form><label for="code">Codul de pe ecranul gazdei</label><div class="cells">${"<i></i>".repeat(6)}<input id="code" maxlength="6" value="${esc(intent?.code)}" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go" /></div><div class="bar"><button disabled>Intră</button></div></form>`;
    const input = ctx.$("input");
    const ok = () => /^[A-HJ-NP-Z2-9]{6}$/.test(input.value);
    const draw = () => {
      input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
      ctx.$$(".cells i").forEach((c, i) => { c.textContent = input.value[i] ?? ""; c.className = input.value[i] ? "full" : i === input.value.length ? "at" : ""; });
      ctx.$(".bar button").disabled = input.value.length < 6;
    };
    ctx.on("input", "input", draw);
    draw();
    ctx.on("submit", "form", (_, e) => {
      e.preventDefault();
      if (!ok()) return note("Codul are 6 caractere, fără I, O, 0 și 1.");
      input.blur();
      begin({ code: input.value });
    });
    input.focus({ preventScroll: true });
  },

  wait(ctx) {
    ctx.el.innerHTML = `${guy(6, "calm")}<h1>Mă conectez la cameră</h1><button class="chip">Renunță</button>`;
    ctx.on("click", ".chip", exitRoom);
  },

  offline(ctx) {
    ctx.el.innerHTML = `<button class="chip" type="button">Renunță</button><div><h1>Fără semnal</h1><p role="status">TOMAPAN se joacă pe internet, cu ceilalți.<br>Când revine conexiunea, continui singur.</p></div><button class="hero" type="button" aria-label="Trezește personajul">${guy(6, "sleep")}</button><div class="bar"><button>Reconectează-te</button></div>`;
    const button = ctx.$(".bar button");
    const retry = async () => { await probe(); if (screen().el === ctx.el) route(); };
    const again = () => ctx.after(5000, async () => { await retry(); again(); });
    again();
    ctx.on("click", ".hero", (b) => greet(ctx, b, 6, "sleep"));
    ctx.on("click", ".chip", exitRoom);
    ctx.on("click", ".bar button", async () => {
      button.disabled = true;
      button.textContent = "Caut semnal…";
      await retry();
      if (!offline) return;
      button.disabled = false;
      button.textContent = "Reconectează-te";
      shake(ctx.$(".hero"));
    });
    const paint = () => { ctx.$(".chip").hidden = !net; };
    paint();
    return paint;
  },

  /** Aceleași benzi înainte de a deschide camera și, pentru gazdă, din lobby. */
  create(ctx) {
    const live = Boolean(state);
    const value = (k) => (live ? state.settings : rules)[k];
    ctx.el.innerHTML = `${top("Regulile", live ? 'class="done"' : 'data-view="home"')}<div class="bands">${Object.entries(OPTION).map(([k, { name }]) => `<div class="band" data-k="${k}" role="group" aria-label="${name}"><button data-d="-1" aria-label="Mai puțin">${ICON.back}</button><div><span>${name}</span><strong aria-live="polite"></strong><i>${SETTINGS[k].options.map(() => "<b></b>").join("")}</i></div><button data-d="1" aria-label="Mai mult">${ICON.next}</button></div>`).join("")}</div><div class="bar"><button class="ok">${live ? "Gata" : "Deschide camera"}</button></div>`;
    const paint = () => {
      for (const [k, { big }] of Object.entries(OPTION)) {
        const band = ctx.$(`[data-k=${k}]`), { options } = SETTINGS[k], at = options.indexOf(value(k));
        $("strong", band).textContent = big(value(k));
        band.querySelectorAll("i b").forEach((x, i) => x.classList.toggle("on", i === at));
        $("[data-d='-1']", band).disabled = !at;
        $("[data-d='1']", band).disabled = at === options.length - 1;
      }
      ctx.$(".ok").disabled = creating;
    };
    ctx.on("click", "[data-d]", (b) => {
      const band = b.closest(".band"), k = band.dataset.k, { options } = SETTINGS[k];
      const v = options[clamp(options.indexOf(value(k)) + Number(b.dataset.d), 0, options.length - 1)];
      if (live) { state.settings[k] = v; send("settings", { settings: { [k]: v } }); } else rules[k] = v;
      paint();
      $("strong", band).style.setProperty("--d", b.dataset.d);
      replay($("strong", band), "slam");
    });
    ctx.on("click", ".done", () => { editing = false; route(); });
    ctx.on("click", ".ok", () => { if (!live) return openRoom(); editing = false; route(); });
    paint();
    return paint;
  },

  lobby(ctx) {
    const { code } = state;
    ctx.el.innerHTML = `${top("Camera", 'class="exit"', '<button class="chip">Regulile</button>')}<div class="code"><strong aria-label="Codul camerei ${[...code].join(" ")}">${code.slice(0, 3)}<br>${code.slice(3)}</strong><button class="qr" aria-label="Mărește codul QR"><img src="/api/rooms/${code}/qr.svg" alt="Cod QR cu linkul camerei" /></button></div><div class="invites"><button class="invite">${user ? "Trimite linkul" : "Trimite invitația"}</button>${user ? '<button class="call"></button>' : ""}</div><div class="menu" role="dialog" hidden></div><div class="arena"></div><p class="wait"></p><div class="bar"><button class="go"></button></div>`;
    const arena = ctx.$(".arena"), mates = new Map(), letters = ctx.$(".code strong");
    // Un cod cu litere late (W, M) nu are voie să împingă QR-ul în afara ecranului.
    fitText(letters, Math.round(Math.min(ctx.el.clientHeight * 0.098, ctx.el.clientWidth * 0.174)), 30, () => ctx.el.clientWidth - ctx.$(".qr").offsetWidth);
    const change = () => { choosing = true; note(""); route(); };

    // Meniul acoperă doar codul camerei, ca personajele și reacțiile lor să rămână la vedere.
    const menu = ctx.$(".menu");
    let target = null, menuDrawn = null;
    const closeMenu = () => {
      if (!target) return;
      mates.get(target)?.classList.remove("picked");
      menu.hidden = true;
      target = menuDrawn = null;
    };
    const drawMenu = () => {
      const p = state.players.find((x) => x.id === target), b = mates.get(target);
      if (!target) return;
      if (!p || !b) return closeMenu();
      const mine = p.id === me, known = user && p.user && p.user !== user.id, relation = known && social.relationTo(p.user), { char } = self();
      const str = `<header><b>${mine ? "Tu" : esc(p.name)}</b>${mine ? `<button data-do="change">Schimbă personajul</button>` : ""}${known ? '<button data-do="person">Profil</button>' : ""}${known && relation === null ? '<button class="go2" data-do="add">Adaugă<span> prieten</span></button>' : known && relation === "incoming" ? '<button class="go2" data-do="accept">Acceptă cererea</button>' : ""}<button class="x" data-do="close" aria-label="Închide">${ICON.close}</button></header>${REACTIONS.map((name, r) => `<button class="mood" data-r="${r}">${pose(char, r)}<small>${name}</small></button>`).join("")}`;
      if (menuDrawn !== str) menu.innerHTML = menuDrawn = str;
      menu.setAttribute("aria-label", mine ? "Reacțiile tale" : p.name);
      const a = ctx.el.getBoundingClientRect(), r = b.getBoundingClientRect();
      menu.style.setProperty("--x", `${r.left + r.width / 2 - a.left}px`);
    };
    ctx.on("click", ".mate", (b, e) => {
      if (b.dataset.p === me && e.target.closest("span")) return change();
      const again = target === b.dataset.p;
      closeMenu();
      if (again) return;
      target = b.dataset.p;
      b.classList.add("picked");
      menu.hidden = false;
      drawMenu();
    });
    ctx.el.addEventListener("click", (e) => { if (target && !e.target.closest(".menu,.mate")) closeMenu(); });
    ctx.el.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
    ctx.on("click", "[data-do]", async (b) => {
      const what = b.dataset.do, p = state.players.find((x) => x.id === target);
      if (what === "change") return change();
      if (what === "close") return closeMenu();
      if (what === "person") return social.openPerson({ ...p, id: p.user });
      b.disabled = true;
      await social.act(p.user, what);
      b.disabled = false;
    });
    ctx.on("click", ".mood", (b) => {
      if (menu.classList.contains("rest")) return;
      if (!net?.send({ t: "react", r: Number(b.dataset.r), to: target })) return note("Nu ești conectat. Încearcă din nou imediat.");
      // Serverul primește cel mult o reacție la 0,9 s; butoanele se odihnesc la fel.
      menu.classList.add("rest");
      ctx.after(950, () => menu.classList.remove("rest"));
    });
    /** Reacția ajunge la toți deodată, de la server. Cel vizat și cel care reacționează se privesc. */
    ctx.el.react = ({ id, r, to }) => {
      const b = mates.get(id), other = mates.get(to);
      if (!b) return;
      const svg = react(ctx, $(".guy", b), b.char, r, "happy");
      if (!other) return;
      const a = b.getBoundingClientRect(), z = other.getBoundingClientRect(), dx = z.left - a.left, dy = z.top - a.top, d = Math.hypot(dx, dy) || 1, face = $(".guy", other);
      glance(svg, dx / d, dy / d);
      glance(face, -dx / d, -dy / d);
      clearTimeout(other.free);
      other.free = ctx.after(1800, () => glance($(".guy", other), 0, 0));
    };
    // Alege numărul de coloane care lasă personajele cât mai mari în spațiul rămas.
    const fit = () => {
      const n = mates.size, w = arena.clientWidth - 20, h = arena.clientHeight - 8;
      let best = 0;
      for (let cols = 1; cols <= Math.min(n, 5); cols++) best = Math.max(best, Math.min(w / cols - 10, (h - 42 * Math.ceil(n / cols)) / (Math.ceil(n / cols) + 0.17)));
      arena.style.setProperty("--w", `${Math.floor(clamp(best, 40, 168))}px`);
    };
    const resized = new ResizeObserver(fit);
    resized.observe(arena);
    ctx.cleanup(() => resized.disconnect());
    ctx.on("click", ".qr", (b) => b.classList.toggle("open"));
    ctx.on("click", ".invite", invite);
    ctx.on("click", ".call", social.openCall);
    ctx.on("click", ".chip", () => { editing = true; route(); });
    ctx.on("click", ".go", () => send("start"));
    const update = () => {
      const { players, settings } = state, n = players.length;
      for (const [id, b] of mates) {
        const p = players.find((x) => x.id === id);
        if (p && p.char !== b.char) { $(".guy", b).outerHTML = guy(b.char = p.char, "happy"); continue; }
        if (p) continue;
        mates.delete(id);
        b.disabled = true;
        if (calm) b.remove();
        else b.animate([{ transform: "none", opacity: 1 }, { transform: "scale(.6)", opacity: 0 }], { duration: 220, easing: "ease-in" }).onfinish = () => b.remove();
      }
      for (const p of players) {
        let b = mates.get(p.id);
        if (!b) {
          b = html(`<button class="mate${p.id === me ? " me" : ""}" data-p="${p.id}">${guy(p.char, "happy")}<span>${p.id === me ? `${ICON.back}Tu${ICON.next}` : ""}</span></button>`);
          b.char = p.char;
          arena.append(b);
          mates.set(p.id, b);
        }
        if (p.id !== me) $("span", b).textContent = p.name;
        b.classList.toggle("off", !p.online);
        b.setAttribute("aria-label", `${p.id === me ? "Schimbă-ți personajul, " : ""}${p.name}${p.id === state.host ? ", gazda" : ""}${p.online ? "" : ", deconectat"}`);
        const crown = $(".crown", b);
        if (p.id !== state.host) crown?.remove();
        else if (!crown) b.prepend(html(CROWN));
      }
      fit();
      const enough = onlineCount() >= MIN_PLAYERS;
      const line = `<b>${esc(Object.entries(OPTION).map(([k, o]) => o.text(settings[k])).join(", "))}</b>${enough ? `${n} jucători. Atinge un personaj ca să reacționezi.` : "Mai trebuie cel puțin un jucător."}`;
      if (ctx.line !== line) ctx.$(".wait").innerHTML = ctx.line = line;
      const call = ctx.$(".call"), near = social.callable().length;
      if (call) call.textContent = near ? `Cheamă prieteni: ${near}` : "Cheamă prieteni";
      drawMenu();
      ctx.$(".chip").hidden = !isHost();
      ctx.$(".go").disabled = !isHost() || !enough;
      ctx.$(".go").textContent = isHost() ? "Start" : "Pornește gazda";
    };
    update();
    return update;
  },

  draw(ctx) {
    const pool = [...LETTERS[state.settings.difficulty]].sort(() => Math.random() - 0.5), SKIN = ["lime", "black", "orange", "white"];
    ctx.el.innerHTML = `<div class="burst" aria-hidden="true"></div><b class="big" aria-live="assertive"></b><p>${roundOf()}</p><div class="peek" aria-hidden="true">${state.players.slice(0, 6).map((p, i) => `<span style="--i:${i}">${guy(p.char)}</span>`).join("")}</div>`;
    const big = ctx.$(".big");
    let shown = false;
    // Tăieturi dure, din ce în ce mai rare: fiecare literă vine cu altă culoare și altă poziție. Litera adevărată vine de la server.
    const cuts = calm || state.phase !== "starting" ? [] : [0, 70, 140, 210, 290, 370, 460, 560, 670, 800, 950, 1130, 1350, 1620];
    cuts.forEach((ms, i) => ctx.after(ms, () => {
      if (shown) return;
      big.textContent = pool[i % pool.length];
      ctx.el.dataset.skin = SKIN[i % 4];
      big.style.transform = `translate(${[0, -14, 16, -8, 12][i % 5]}cqw,${[0, 8, -6, 10, -9][i % 5]}cqh) scale(${[1, 1.35, 0.85, 1.2, 0.95][i % 5]}) rotate(${[0, -8, 6, -4, 9][i % 5]}deg)`;
    }));
    ctx.after(cuts.length ? 1980 : 0, () => { if (!shown) { big.textContent = ""; ctx.el.dataset.skin = "black"; } });
    const update = () => {
      if (shown || state.phase !== "playing") return;
      shown = true;
      big.textContent = state.letter;
      big.style.transform = "";
      ctx.el.dataset.skin = "lime";
      ctx.el.classList.add("done");
      shake(ctx.el, true);
      ctx.$$(".guy").forEach((g) => mood(g, "shout"));
      const { seq } = state;
      ctx.after(Math.max(0, state.startedAt - serverNow()), () => { drawnSeq = seq; route(); });
    };
    update();
    return update;
  },

  round(ctx) {
    drawnSeq = state.seq;
    const watching = !self()?.inRound, { letter, categories } = state;
    ctx.el.classList.toggle("watch", watching);
    ctx.el.innerHTML = `<div class="ghost" aria-hidden="true"></div><header class="head"><b class="letter" aria-label="Litera ${letter}">${letter}</b><div>${EXIT}<p></p><strong role="timer"></strong></div></header><div class="fuse"><i></i></div>
      <div class="race" aria-hidden="true"></div>
      ${watching ? "" : `<form class="strips" autocomplete="off">${categories.map(catOf).map((c) => `<label class="strip"><span class="tile">${ICON[c.id]}</span><input name="${c.id}" value="${esc(draft.answers[c.id])}" placeholder="${c.one}" aria-label="${c.one}" maxlength="${MAX_ANSWER}" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="next" /></label>`).join("")}</form>`}
      <div class="pit"><p role="status"></p>${watching ? "" : '<button class="stop" type="button" data-bleed><svg viewBox="0 0 100 100" aria-hidden="true"><path class="edge" d="M30 1h40l29 29v40L70 99H30L1 70V30z"/><path class="fill" d="M32 6h36l26 26v36L68 94H32L6 68V32z"/></svg><span>STOP</span><small></small></button>'}</div><div class="slamBox" aria-hidden="true"><b>STOP</b></div>`;
    const inputs = ctx.$$("input"), stop = ctx.$(".stop"), race = ctx.$(".race"), pit = ctx.$(".pit p"), label = ctx.$(".head p"), timer = ctx.$("[role=timer]"), fuse = ctx.$(".fuse"), racers = new Map();
    const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
    let stopped = state.phase !== "playing", shown = null, moods = "";

    // Mesajele de la server ating doar cursa, starea câmpurilor și textele; valorile scrise nu se rescriu niciodată.
    const mark = (i) => i.parentNode.classList.toggle("ok", Boolean(i.value.trim()));
    inputs.forEach(mark);
    ctx.on("input", "input", (i) => {
      draft.answers[i.name] = i.value;
      draft.at[i.name] = Math.round(serverNow() - state.startedAt);
      mark(i);
      saveTimer ??= setTimeout(sendAnswers, 400);
    });
    ctx.on("submit", "form", (_, e) => e.preventDefault());
    ctx.on("keydown", "input", (i, e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      const at = inputs.indexOf(i);
      (inputs.slice(at + 1).find((x) => !x.value) ?? inputs.find((x) => !x.value) ?? inputs[(at + 1) % inputs.length]).focus();
    });
    ctx.after(calm ? 0 : 350, () => { if (!ctx.el.contains(document.activeElement)) inputs.find((i) => !i.value)?.focus({ preventScroll: true }); });
    ctx.on("click", ".stop", () => {
      if (!canStop()) return shake(stop);
      clearTimeout(saveTimer);
      saveTimer = null;
      send("stop", { answers: draft.answers, at: draft.at });
    });

    const rule = () => stopRule(serverNow() - state.startedAt, state.settings.seconds, categories.length);
    const canStop = () => state.phase === "playing" && !watching && countFilled(draft.answers) >= rule().need;

    const update = () => {
      const player = self(), locked = Boolean(player?.locked);
      const list = [...(watching ? [] : [player]), ...state.players.filter((p) => p.id !== me)].filter((p) => p?.inRound);
      for (const [id, d] of racers) if (!list.some((p) => p.id === id)) { d.remove(); racers.delete(id); }
      for (const p of list) {
        let d = racers.get(p.id);
        if (!d) {
          d = html(`<div style="--t:${TINT[p.char]}" class="${p.id === me ? "mine" : ""}">${guy(p.char)}<i></i><span>${esc(p.name)}</span></div>`);
          race.append(d);
          racers.set(p.id, d);
        }
        d.classList.toggle("off", !p.online);
      }
      race.style.setProperty("--n", list.length);
      const editable = isPlaying() && !locked;
      for (const i of inputs) if (i.disabled === editable) i.disabled = !editable;
      ctx.el.classList.toggle("sent", state.phase === "collecting" || locked);
      if (state.stoppedBy && !stopped) {
        stopped = true;
        shake(ctx.el, true);
        if (state.stoppedBy === me) { document.activeElement?.blur?.(); ctx.el.classList.add("halted"); }
      }
      const by = state.stoppedBy === me ? "Ai oprit runda" : state.stoppedBy ? `${state.players.find((p) => p.id === state.stoppedBy)?.name ?? "Cineva"} a apăsat STOP` : "";
      setText(label, by || roundOf());
      label.classList.toggle("alarm", Boolean(by));
    };
    update();

    ctx.raf(() => {
      const { phase, settings, players } = state, left = secondsLeft(), whole = Math.ceil(left), { need, next } = rule();
      const total = phase === "grace" ? settings.grace : settings.seconds, last = left <= 5 && isPlaying(), ready = canStop(), mine = countFilled(draft.answers);
      setText(timer, phase === "collecting" ? "0" : Number.isFinite(whole) ? String(whole) : "∞");
      fuse.style.setProperty("--k", phase === "collecting" ? 0 : Number.isFinite(left) && total ? clamp(left / total, 0, 1) : 1);
      if (last && whole !== shown) {
        shown = whole;
        const ghost = ctx.$(".ghost");
        ghost.textContent = whole || "";
        replay(ghost, "hit");
        if (!watching && !self()?.locked) shake(ctx.$(".strips"));
      }
      ctx.el.classList.toggle("last", last);
      if (stop) {
        stop.classList.toggle("ready", ready);
        stop.setAttribute("aria-disabled", !ready);
        setText($("small", stop), ready || phase !== "playing" ? "" : `${mine} din ${need}`);
      }
      setText(pit, watching ? (phase === "collecting" ? "Se adună răspunsurile" : "Runda e în curs. Intri la următoarea.")
        : phase === "collecting" ? "Se adună răspunsurile"
        : self()?.locked ? "Ai oprit runda. Ceilalți se grăbesc!"
        : phase === "grace" ? "Termină repede!"
        : ready ? "Lovește STOP!"
        : next ? `Peste ${Math.ceil(next.inMs / 1000)} s ajung ${next.need} răspunsuri` : `Îți trebuie ${need} răspunsuri`);

      const filled = [...racers.keys()].map((id) => (id === me ? mine : players.find((p) => p.id === id)?.filled ?? 0)), max = Math.max(0, ...filled), key = `${last}${filled}`;
      if (key === moods) return;
      moods = key;
      [...racers.values()].forEach((d, i) => {
        const k = filled[i];
        d.style.setProperty("--k", k / categories.length);
        mood($(".guy", d), k === categories.length ? "win" : last ? "worry" : k && k === max ? "happy" : "calm");
      });
    });
    return update;
  },

  /** O categorie odată. Cadrul se calculează din ora serverului, deci mesajele și refreshul nu repornesc nimic. */
  reveal(ctx) {
    const { seq, categories, letter } = state, n = state.results.players.length;
    ctx.el.innerHTML = `<canvas aria-hidden="true"></canvas>${EXIT}<p class="sr" role="status"></p><ul class="picks"></ul><div class="bar"><button class="next"></button></div>`;
    const canvas = ctx.$("canvas"), g = canvas.getContext("2d"), list = ctx.$(".picks"), bar = ctx.$(".bar"), next = ctx.$(".next"), said = ctx.$("[role=status]");
    let scale = 1, inset = 0, H = 758, dpr = 1, dirty = true, done = false, shown = -1, bump = null, awake = 0, now, last;

    const view = (i) => {
      const cat = categories[i], cells = state.results.cells[cat];
      return {
        i, cat, letter, count: categories.length, me, round: roundOf(), title: catOf(cat).label.toUpperCase(), bonus: state.reveal.i === i && state.reveal.bonus, next: categories[i + 1] && catOf(categories[i + 1]).label.toUpperCase(),
        hint: "Atinge un răspuns ca să vezi detaliile",
        rows: state.results.order[cat].map((id) => {
          const c = cells[id], p = state.results.players.find((x) => x.id === id);
          return { id, char: p.char, name: p.name, answer: written(c), key: c.id, ms: c.ms, pts: c.points, status: c.status, voted: c.voted };
        }),
      };
    };
    const size = () => {
      const w = ctx.el.clientWidth;
      scale = w / 390;
      inset = parseFloat(getComputedStyle(ctx.el).paddingTop);
      bar.style.setProperty("--foot", `${70 * scale}px`);
      H = (ctx.el.clientHeight - inset - (bar.offsetHeight - 70 * scale)) / scale;
      dpr = Math.min(2.5, devicePixelRatio);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(ctx.el.clientHeight * dpr);
      const { top: y, row } = table(H, n);
      list.style.top = `${inset + y * scale}px`;
      list.style.setProperty("--row", `${row * scale}px`);
      dirty = true;
    };
    const resized = new ResizeObserver(size);
    resized.observe(ctx.el);
    ctx.cleanup(() => resized.disconnect());
    fontsReady.then(() => { dirty = true; });

    const finished = () => serverNow() >= state.reveal.at + revealMs(n, state.reveal.bonus);
    const pick = (cat) => (r) => {
      const c = state.results.cells[cat][r.id];
      const text = `${verdict(c)}${c.points ? `, ${WHY[c.points]}` : ""}`, label = `${r.name}: ${r.answer || "fără răspuns"}, ${r.pts} ${points(r.pts)}. ${text}`;
      if (c.status === "empty") return `<li><span class="sr">${esc(label)}</span></li>`;
      const shown = inDictionary(c) ? confirmed(c) : c.status === "corrected" && c.voted == null ? `„${r.answer}” corectat în ${c.name}` : text;
      return `<li>${drawer(label, shown, actionOn(cat, r.id, c))}</li>`;
    };
    /** Ce se vede doar după ce categoria e completă: rândurile de atins și butonul gazdei. */
    const settle = () => {
      const { i } = state.reveal, cat = categories[i];
      done = finished();
      ctx.el.classList.toggle("done", done);
      ctx.el.classList.toggle("lead", done && isHost());
      next.disabled = !done || !isHost() || Boolean(state.vote);
      next.textContent = i + 1 < categories.length ? "Categoria următoare" : "Vezi clasamentul";
      if (!done) return list.replaceChildren();
      sync(list, now.rows.map(pick(cat)));
      const key = `${seq}:${cat}`, pts = Object.fromEntries(now.rows.map((r) => [r.id, r.pts]));
      if (seen[key] && now.rows.some((r) => seen[key][r.id] !== r.pts)) bump = { from: seen[key], start: performance.now() + 300 };
      seen[key] = pts;
    };
    const update = () => {
      if (!state.reveal) return;
      const { i } = state.reveal;
      now = view(i);
      last = i ? view(i - 1) : null;
      if (shown !== i) { shown = i; bump = null; said.textContent = `${catOf(categories[i]).label}, categoria ${i + 1} din ${categories.length}`; }
      dirty = true;
      settle();
    };
    size();
    update();

    ctx.raf(() => {
      if (!state.reveal) return;
      let t = (serverNow() - state.reveal.at) / 1000;
      if (!done && finished()) { settle(); awake = performance.now() + 500; } // cât apare și butonul gazdei
      if (done && !dirty && !bump && performance.now() > awake) return;
      dirty = false;
      let k = bump ? (performance.now() - bump.start) / 900 : 0;
      if (k >= 1) { bump = null; dirty = true; }
      now.bump = bump && { from: bump.from, k: Math.max(0, k) };
      // Fără animații: fiecare jucător apare direct la locul lui, în același ritm.
      if (calm && t >= 0) t = t < REVEAL.intro ? REVEAL.intro - 0.001 : done ? t : REVEAL.intro + Math.min(n, Math.floor((t - REVEAL.intro) / REVEAL.single)) * REVEAL.single;
      const k2 = dpr * scale;
      g.setTransform(k2, 0, 0, k2, 0, inset * dpr);
      if (t < 0 && last) drawReveal(g, last, 1e3, H, clamp(t / 0.24 + 1, 0, 1));
      else drawReveal(g, now, t, H);
    });
    ctx.on("click", ".next", () => send("next", { i: state.reveal.i }));
    ctx.on("click", ".contest", (b) => send("contest", { cat: b.dataset.cat, id: b.dataset.id }));
    ctx.on("click", ".flag", (b) => report(b.dataset));
    ctx.on("click", ".picks li", toggleRow);
    return update;
  },

  results(ctx) {
    const cats = state.categories.map(catOf), { results } = state, mine = results.players.some((p) => p.id === me);
    ctx.el.innerHTML = `<div class="view"><div class="track">${["me", ...cats].map((c, i) => `<section class="scroll">${EXIT}<h2>${i ? c.label : mine ? 'Ai luat <b class="n">0</b> <span></span>' : `Runda cu litera ${results.letter}`}</h2><ul class="${i ? "versus" : "own"}"></ul></section>`).join("")}</div></div><nav class="tabs" aria-label="Categorii"><button data-i="0">${mine ? "Tu" : "Tot"}</button>${cats.map((c, i) => `<button data-i="${i + 1}">${ICON[c.id]}</button>`).join("")}</nav><div class="bar"><button class="ready">Vezi clasamentul</button></div>`;
    const tabs = ctx.$$(".tabs button"), lists = ctx.$$("ul");

    const ownRow = (c, i) => {
      const x = state.results.cells[c.id][me];
      if (!x) return `<li><button data-i="${i + 1}"><span class="tile">${ICON[c.id]}</span><span class="t"><em>${c.label}</em></span></button></li>`;
      const text = verdict(x);
      return `<li class="p${x.points}" style="--i:${i}"><button data-i="${i + 1}"><span class="tile">${ICON[c.id]}</span><span class="t"><em>${esc(written(x)) || "nimic"}</em>${text === "Corect" || x.status === "empty" ? "" : `<small>${esc(text)}</small>`}</span><b>${x.points}</b></button></li>`;
    };
    const row = (cat) => (p, i) => {
      const x = state.results.cells[cat][p.id], side = actionOn(cat, p.id, x), known = inDictionary(x);
      return `<li class="p${x.points}" style="--i:${i}">${guy(p.char, x.points >= 10 ? "win" : x.points ? "happy" : "worry")}<span class="t"><small>${nameOf(p)}</small><em>${esc(written(x)) || "nimic"}</em><small class="v">${esc(verdict(x))}${x.points ? `, ${WHY[x.points]}` : ""}</small></span>${known ? `<i class="ok">${ICON.check}</i>` : side || "<i></i>"}<b>${x.points}</b>${known ? drawer(`${p.name}: ${written(x)}. Detalii`, confirmed(x), side) : ""}</li>`;
    };
    const update = () => {
      const { cells, players } = state.results;
      const ordered = [...players].sort((a, b) => (b.id === me) - (a.id === me));
      sync(lists[0], cats.map(ownRow));
      cats.forEach((c, i) => {
        sync(lists[i + 1], ordered.map(row(c.id)));
        const doubt = Object.values(cells[c.id]).some((x) => x.status === "unknown" && x.voted == null && !contestOf(c.id, x)?.result);
        tabs[i + 1].classList.toggle("doubt", doubt);
        tabs[i + 1].setAttribute("aria-label", `${c.label}${doubt ? ", de verificat" : ""}`);
      });
      const total = players.find((p) => p.id === me)?.total;
      if (!mine || total === ctx.total) return;
      ctx.$("h2 span").textContent = points(total);
      count(ctx.$(".n"), ctx.total = total);
    };
    update();
    pager(ctx, page, (i) => { page = i; });
    ctx.on("click", ".contest", (b) => send("contest", { cat: b.dataset.cat, id: b.dataset.id }));
    ctx.on("click", ".flag", (b) => report(b.dataset));
    ctx.on("click", ".versus li", toggleRow);
    ctx.on("click", ".ready", () => { after = "standings"; route(); });
    return update;
  },

  vote(ctx) {
    const { n } = state.vote, contest = state.contests[n], { cat } = contest, label = catOf(cat).label;
    const row = state.results.cells[cat], authors = state.results.players.filter((p) => row[p.id].id === contest.id && canContest(row[p.id])), x = row[authors[0].id];
    const eligible = state.vote.voters.includes(me), fixed = x.status === "corrected";
    const who = authors.some((p) => p.id === me) ? "răspunsul tău" : `${fixed ? "" : "zice "}${esc(listNames(authors.slice(0, 2).map((p) => p.name)))}${authors.length > 2 ? ` și încă ${authors.length - 2}` : ""}`;
    const forms = [...new Set(authors.map((p) => `„${written(row[p.id])}”`))];
    ctx.el.innerHTML = `<header class="vh"><span class="tile">${ICON[cat]}</span><h1>${fixed ? "Acceptăm corectura?" : `Merge la ${label.toLowerCase()} cu ${state.results.letter}?`}</h1><strong role="timer"></strong></header><div class="fuse"><i></i></div><div class="sign"><b>${esc(judged(x))}</b></div><div class="by">${authors.slice(0, 3).map((p) => guy(p.char, "worry")).join("")}<span>${who}${fixed ? `, scris ${esc(listNames(forms))}` : ""}</span><a href="https://www.google.com/search?q=${encodeURIComponent(`${judged(x)} ${label}`)}" target="_blank" rel="noopener noreferrer">${ICON.search}Google</a></div>
      <div class="urn" aria-hidden="true"></div><p class="tally" role="status"></p><div class="ring2"><button class="no" data-bleed><span>Respinge</span></button><button class="yes" data-bleed><span>Acceptă</span></button></div>`;
    const sign = ctx.$(".sign b"), urn = ctx.$(".urn"), tally = ctx.$(".tally"), buttons = ctx.$$(".ring2 button");
    fitText(sign, 74, 22, () => ctx.el.clientWidth - 34);
    let over = false;
    // Punctele de dinainte de vot, ca verdictul să arate diferența reală.
    const before = Object.fromEntries(Object.entries(row).map(([id, c]) => [id, c.points]));

    const finish = ({ yes, no }) => {
      over = true;
      const won = yes > no, lostVote = yes < no;
      const scores = state.results.cells[cat], moved = state.results.players.filter((p) => scores[p.id].points !== before[p.id])
        .sort((a, b) => authors.some((x) => x.id === b.id) - authors.some((x) => x.id === a.id));
      const box = html(`<div class="verdict ${won ? "won" : lostVote ? "lost" : "tie"}" role="status"><h1>${won ? "ACCEPTAT" : lostVote ? "RESPINS" : "EGALITATE"}</h1><p>${esc(judged(x))}</p><div class="jury">${authors.slice(0, 4).map((p) => `<div>${guy(p.char, won ? "win" : lostVote ? "worry" : "calm")}<span>${nameOf(p)}</span></div>`).join("")}</div>
        <div class="score"><div><b>${yes}</b><span>pentru</span></div><i></i><div><b>${no}</b><span>împotrivă</span></div></div>
        <ul>${moved.slice(0, 4).map((p) => { const d = scores[p.id].points - before[p.id]; return `<li>${nameOf(p)}<b>${d > 0 ? "+" : "−"}${Math.abs(d)}</b></li>`; }).join("") || "<li>Punctajul rămâne la fel</li>"}${moved.length > 4 ? `<li>și încă ${moved.length - 4}</li>` : ""}</ul></div>`);
      ctx.el.replaceChildren(box);
      fitText($("h1", box), Math.round(clamp(ctx.el.clientWidth * 0.19, 44, 78)), 30, () => ctx.el.clientWidth - 32);
      if (!calm) {
        shake(box, true);
        box.querySelectorAll(".jury .guy").forEach((g, i) => {
          g.style.transformOrigin = "50% 100%";
          const motion = won ? [[0, 1, 1], [0, 1.12, 0.84], [-34, 0.94, 1.1], [0, 1.12, 0.86], [-22, 0.96, 1.07], [0, 1.08, 0.92], [0, 1, 1]] : lostVote ? [[0, 1, 1], [0, 1.16, 0.76], [0, 1.1, 0.84], [0, 1.12, 0.82]] : [[0, 1, 1], [0, 1.04, 0.95], [0, 1, 1]];
          g.animate(motion.map(([y, sx, sy]) => ({ transform: `translateY(${y}%) scale(${sx},${sy})` })), { duration: won ? 1100 : 700, delay: 220 + i * 70, easing: "ease-in-out", fill: "forwards" });
          if (lostVote) $(".eyes", g).animate([1, 0.08, 1, 1, 0.08, 1].map((k) => ({ transform: `scaleY(${k})` })), { duration: 900, delay: 420 + i * 70 });
        });
      }
      // Dacă urmează alt vot, timpul lui curge deja: verdictul stă mai puțin pe ecran.
      ctx.after(state.vote ? 1500 : 2300, () => {
        screen().done = true;
        if (!state.reveal) { after = "results"; page = state.categories.indexOf(cat) + 1; }
        route();
      });
    };
    const update = () => {
      const { result } = state.contests[n] ?? {};
      if (over) return;
      if (result) return finish(result);
      const { voters, cast } = state.vote;
      while (urn.childElementCount < voters.length) urn.append(document.createElement("i"));
      while (urn.childElementCount > voters.length) urn.lastElementChild.remove();
      [...urn.children].forEach((d, i) => d.classList.toggle("in", i < cast));
      buttons.forEach((b) => { b.disabled = !eligible || state.voted; });
      ctx.el.classList.toggle("voted", state.voted);
      const waiting = state.contests.length - n - 1;
      tally.textContent = `${state.voted ? "Ai votat. " : eligible ? "" : authors.some((p) => p.id === me) ? "Votează ceilalți. " : "Votează cine a jucat runda. "}${cast} din ${voters.length} voturi${waiting ? `, încă ${waiting} la rând` : cast || state.voted ? "" : ", votul e anonim"}`;
    };
    ctx.on("click", ".ring2 button", (b) => {
      if (over || !eligible || state.voted) return;
      const accept = b.classList.contains("yes");
      ctx.el.classList.remove("saidYes", "saidNo");
      ctx.el.classList.add(accept ? "saidYes" : "saidNo");
      shake(ctx.$(".sign"));
      send("vote", { n, accept });
    });
    ctx.raf(() => {
      if (over) return false;
      const left = state.vote?.n === n ? secondsLeft() : 0;
      ctx.$("[role=timer]").textContent = Math.min(15, Math.ceil(left));
      ctx.$(".fuse").style.setProperty("--k", clamp(left / 15, 0, 1));
      ctx.el.classList.toggle("last", left <= 5);
    });
    update();
    return update;
  },

  standings(ctx) {
    ctx.el.innerHTML = `<header class="sh"><h1>Clasament</h1>${EXIT}<div><p role="status"></p><button class="chip">Răspunsuri</button></div></header><ol class="run"></ol><div class="bar split"><button class="main"></button><button class="end">Încheie</button></div>`;
    const list = ctx.$("ol"), bar = ctx.$(".bar"), main = ctx.$(".main"), end = ctx.$(".end");
    let drawn = "";
    const build = (still) => {
      const gainOf = (id) => state.results.players.find((p) => p.id === id)?.total ?? 0;
      const rank = state.standings, before = [...rank].sort((a, b) => (b.score - gainOf(b.id)) - (a.score - gainOf(a.id))), max = Math.max(1, rank[0]?.score);
      list.classList.toggle("in", still);
      list.style.setProperty("--n", rank.length);
      list.innerHTML = rank.map((p, i) => {
        const was = before.indexOf(p), old = p.score - gainOf(p.id);
        return `<li data-p="${p.id}" style="--from:${was - i};--w:${p.score / max};--w0:${old / max};--t:${TINT[p.char]}"><div class="lane"><span><em>${p.rank}. ${nameOf(p)}</em></span></div><div class="rider">${guy(p.char, p.rank === 1 && p.score ? "win" : was > i ? "happy" : was < i ? "worry" : "calm")}</div><b data-to="${p.score}">${still ? p.score : old}</b></li>`;
      }).join("");
      ctx.$$(".lane em").forEach((e) => fitText(e, Math.round(clamp(list.firstElementChild.clientHeight * 0.33, 17, 24)), 13, () => e.clientWidth));
      if (!still) ctx.after(450, () => { list.classList.add("in"); ctx.$$("ol b").forEach((b) => count(b, Number(b.dataset.to), 1000)); });
    };
    const update = () => {
      const key = JSON.stringify(state.standings);
      if (key !== drawn) { build(Boolean(drawn)); drawn = key; }
      const { players } = state, ready = players.filter((p) => p.ready).length, mine = self()?.ready, enough = isLastRound() || onlineCount() >= MIN_PLAYERS;
      for (const li of list.children) {
        const p = players.find((x) => x.id === li.dataset.p), span = $(".lane span", li), tick = $(".ico", span);
        li.classList.toggle("off", !p?.online);
        if (!p?.ready) tick?.remove();
        else if (!tick) span.append(html(ICON.check));
      }
      ctx.$("p").textContent = !enough ? "Mai trebuie un jucător conectat" : ready ? `Gata ${ready} din ${players.length}` : `după ${roundOf().toLowerCase()}`;
      // Gazda poate merge mai departe și fără să aștepte pe toată lumea.
      const force = mine && isHost();
      main.textContent = force ? (isLastRound() ? "Vezi podiumul" : "Pornește acum") : mine ? "Aștept ceilalți" : "Gata";
      main.disabled = mine && !(force && enough);
      end.hidden = !isHost() || isLastRound();
      bar.classList.toggle("split", !end.hidden);
    };
    ctx.on("click", ".main", () => send(self()?.ready ? "start" : "ready"));
    ctx.on("click", ".end", () => ask("Închei partida pentru toți?", "Închei", () => send("end")));
    ctx.on("click", ".chip", () => { after = "results"; route(); });
    update();
    return update;
  },

  podium(ctx) {
    const accounts = new Map(), rank = state.standings, winners = rank.filter((p) => p.rank === 1), solo = winners.length === 1, order = [1, 0, 2].filter((i) => rank[i]);
    ctx.el.innerHTML = `<div class="rays" aria-hidden="true" data-bleed></div><canvas class="conf" aria-hidden="true"></canvas><header class="ph"><h1>${solo ? nameOf(winners[0]) : "Egalitate"}</h1><p>${solo ? (winners[0].id === me ? "Ai câștigat" : "a câștigat") : `${esc(listNames(winners.map((p) => (p.id === me ? "Tu" : p.name)).sort((a, b) => (b === "Tu") - (a === "Tu"))))},`} cu ${winners[0].score} ${points(winners[0].score)}</p></header><div class="stand">${order.map((i) => rank[i]).map((p) => `<div class="pil k${p.rank - 1}" data-p="${p.id}" style="--t:${TINT[p.char]}">${p.rank === 1 ? CROWN : ""}${guy(p.char, p.rank === 1 ? "win" : "happy")}<div class="block"><b>${p.rank}</b><span>${solo && p.rank === 1 ? "" : nameOf(p)}</span><small>${p.score}</small></div><div class="meet"></div></div>`).join("")}</div>
      <ol class="fans">${rank.slice(3).map((p, i) => `<li data-p="${p.id}" style="--i:${i}">${guy(p.char, "happy")}<span>${p.rank}. ${nameOf(p)}</span><small>${p.score}</small><div class="meet"></div></li>`).join("")}</ol><div class="bar split"><button class="again"></button><button class="exit2">Acasă</button></div>`;
    fitText(ctx.$("h1"), Math.round(clamp(Math.min(ctx.el.clientWidth * 0.21, ctx.el.clientHeight * 0.11), 50, 88)), 30, () => ctx.$("h1").clientWidth);
    ctx.after(60, () => ctx.el.classList.add("in"));
    ctx.after(calm ? 0 : 2150, () => { shake(ctx.el, true); ctx.el.classList.add("boom"); });
    ctx.on("click", ".again", () => send("rematch"));
    ctx.on("click", ".exit2", () => ask("Ieși din cameră?", "Ies", exitRoom));

    const canvas = ctx.$("canvas"), g = canvas.getContext("2d"), dpr = Math.min(2, devicePixelRatio), W = ctx.el.clientWidth, H = ctx.el.clientHeight, bits = [];
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    g.scale(dpr, dpr);
    const fire = (x, dir) => {
      for (let i = 0; i < 46; i++) {
        const a = -Math.PI / 2 + dir * (0.15 + Math.random() * 0.55), v = 430 + Math.random() * 520;
        bits.push({ x, y: H * 0.8, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: 6 + Math.random() * 9, h: 10 + Math.random() * 15, r: Math.random() * 6, s: Math.random() * 12 - 6, c: ["#c6ff1a", "#ff6a1a", "#fff", TINT[winners[0].char]][i % 4] });
      }
    };
    if (!calm) {
      [2150, 2600, 4200, 6400].forEach((ms) => ctx.after(ms, () => { fire(-5, 1); fire(W + 5, -1); }));
      let t = 0;
      ctx.raf((dt) => {
        t += dt;
        g.clearRect(0, 0, W, H);
        for (let i = bits.length; i--;) {
          const b = bits[i];
          b.vy += 620 * dt; b.vx *= 1 - 0.9 * dt; b.vy *= 1 - 0.7 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.s * dt;
          if (b.y > H + 30) { bits.splice(i, 1); continue; }
          g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.transform(1, 0, -0.35, Math.cos(b.r * 1.7), 0, 0); g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); g.restore();
        }
        return t < 7 || bits.length > 0;
      });
    }
    const update = () => {
      ctx.$(".again").disabled = !isHost();
      ctx.$(".again").textContent = isHost() ? "Revanșă" : "Aștept gazda";
      for (const p of state.players) if (p.user) accounts.set(p.id, p.user); // rămân și după ce jucătorul iese
      ctx.$$("[data-p]").forEach((el) => {
        const id = accounts.get(el.dataset.p), { name } = rank.find((p) => p.id === el.dataset.p), meet = $(".meet", el);
        const str = !user || !id || id === user.id ? "" : `<button class="tap" aria-label="Profil: ${esc(name)}"></button>${social.relationTo(id) === null ? `<button class="plus" aria-label="Adaugă prieten: ${esc(name)}">${ICON.plus}</button>` : ""}`;
        if (meet.drawn !== str) meet.innerHTML = meet.drawn = str;
      });
    };
    ctx.on("click", ".meet button", async (b) => {
      const p = rank.find((x) => x.id === b.closest("[data-p]").dataset.p), id = accounts.get(p.id);
      if (b.classList.contains("tap")) return social.openPerson({ ...p, id });
      b.disabled = true;
      await social.act(id, "add");
      b.disabled = false;
    });
    update();
    return update;
  },
};

async function invite() {
  const url = `${location.origin}/?room=${state.code}`;
  try {
    // share și clipboard există doar pe https:// sau localhost
    if (navigator.share) return await navigator.share({ title: "TOMAPAN", url });
    if (navigator.clipboard) await navigator.clipboard.writeText(url);
    else {
      const field = html(`<textarea style="position:fixed;opacity:0">${esc(url)}</textarea>`);
      document.body.append(field);
      field.select();
      const copied = document.execCommand("copy");
      field.remove();
      if (!copied) throw new Error();
    }
    note("Link copiat. Trimite-l prietenilor.");
  } catch (e) {
    if (e.name !== "AbortError") note("Nu am putut copia linkul. Trimite codul camerei.");
  }
}

// ---------- pornire ----------

const urlCode = (new URLSearchParams(location.search).get("room") || "").toUpperCase();
if (/^[A-HJ-NP-Z2-9]{6}$/.test(urlCode)) {
  intent = { code: urlCode };
  // Cu cont sau după refresh intrăm direct în cameră; un invitat cu un link nou își confirmă numele.
  loaded.then(() => (user || (myName && urlCode === store("tomapan_room")) ? enter(urlCode) : show("name")));
} else {
  show("home");
  loaded.then(() => { if (!net && view === "home") route(); });
  if (urlCode) note("Linkul nu are un cod de cameră valid.");
}
