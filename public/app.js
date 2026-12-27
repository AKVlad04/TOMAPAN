import { CATEGORIES, LETTERS, MAX_ANSWER, MAX_NAME, MIN_PLAYERS, SETTINGS, countFilled, stopRule } from "./shared/rules.js";
import { connect } from "./net.js";
import { CROWN, ICON, TINT, guy, logo } from "./art.js";
import { $, app, calm, clamp, count, esc, fitText, html, mount, replay, screen, shake, sync } from "./ui.js";

let net = null;
let me = null;
let state = null;
let clockOffset = 0; // ora serverului − ora telefonului
let draft = { seq: 0, answers: {} };
let finalSentFor = -1;
let saveTimer = null;

// Ce ține doar de acest telefon, nu de cameră.
let view = "home"; // ecranul dinaintea camerei: home, name, join, create
let intent = null; // ce urmează după nume: { code } sau { create: true }
let creating = false;
let rules = Object.fromEntries(Object.entries(SETTINGS).map(([k, s]) => [k, s.default]));
let newRoom = false; // camera tocmai creată primește regulile alese la primul mesaj
let editing = false; // gazda schimbă regulile din lobby
let after = "results"; // în pauza dintre runde: results sau standings
let page = 0; // pagina de rezultate deschisă
let drawnSeq = -1; // runda a cărei extragere s-a încheiat pe acest telefon
let stoppedAt = 0;
let waitTimer = null;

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

app.addEventListener("click", (e) => {
  if (e.target.closest(".exit")) ask("Ieși din cameră?", "Ies", exitRoom);
  if (e.target.closest(".about")) $("#about").showModal();
  const go = e.target.closest("[data-view]");
  if (go) show(go.dataset.view);
});

// ---------- intrare și ieșire ----------

function show(name) { view = name; route(); }

/** Fără nume nu se intră nicăieri: îl cerem o singură dată, apoi continuăm. */
function begin(next) {
  intent = next;
  if (!myName) return show("name");
  if (next.create) return show("create");
  enter(next.code);
}

function reset() {
  net?.close();
  net = me = state = null;
  draft = { seq: 0, answers: {} };
  finalSentFor = drawnSeq = -1;
  newRoom = editing = lost = false;
  after = "results";
  page = 0;
  clearTimeout(saveTimer);
  saveTimer = null;
  clearTimeout(waitTimer);
  waitTimer = null;
  if ($("#ask").open) $("#ask").close();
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
    code, token, name: myName,
    onMessage,
    onOnline: (ok) => { lost = !ok && Boolean(state); showNote(); },
    onClosed: (reason) => {
      const inside = Boolean(state);
      reset();
      intent = { code };
      note(reason || "Conexiunea s-a închis.");
      show(inside ? "home" : "join");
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
    // Aceeași rundă: ce e pe ecran e mai nou decât ce a apucat să ajungă la server.
    if (draft.seq === msg.seq) sendAnswers();
    else draft = { seq: msg.seq, answers: msg.answers };
    return;
  }
  if (msg.t !== "state") return;
  const before = state;
  state = msg;
  clockOffset = msg.now - Date.now();
  if (draft.seq !== msg.seq) draft = { seq: msg.seq, answers: {} };
  if (before?.seq !== msg.seq) { after = "results"; page = 0; }
  if (before && before.phase !== msg.phase) note("");
  if (before && before.host !== me && msg.host === me) note("Acum ești gazda camerei.");
  store("tomapan_room", msg.code);
  if (newRoom && msg.phase === "lobby" && isHost()) {
    newRoom = false;
    send("settings", { settings: rules });
  }
  if (msg.phase === "collecting" && self()?.inRound && finalSentFor !== msg.seq && sendAnswers({ final: true })) finalSentFor = msg.seq;
  if (before?.phase === "playing" && !before.stoppedBy && msg.stoppedBy === me) stoppedAt = Date.now();
  route();
}

function sendAnswers(extra) {
  clearTimeout(saveTimer);
  saveTimer = null;
  return net?.send({ t: "answers", seq: draft.seq, answers: draft.answers, ...extra });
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
  if (!net) return open(view);
  if (!state) {
    // Conectarea durează de obicei o clipă; ecranul de așteptare apare doar dacă întârzie.
    waitTimer ??= setTimeout(() => { if (net && !state) open("wait"); }, 600);
    return;
  }
  clearTimeout(waitTimer);
  const { phase, seq } = state;
  const now = screen();
  if (phase === "lobby") {
    editing &&= isHost();
    return editing ? open("create", "room") : open("lobby");
  }
  editing = false;
  if (phase === "starting" || (phase === "playing" && drawnSeq !== seq && state.startedAt > serverNow())) return open("draw", seq);
  if (isPlaying() || phase === "collecting") return open("round", seq, now?.name === "draw");
  if (phase === "finished") return open("podium", seq);
  // Cine a apăsat STOP vede întâi lovitura, apoi rezultatele.
  const slam = stoppedAt + 800 - Date.now();
  if (now?.name === "round" && slam > 0) return void setTimeout(() => state && route(), slam);
  if (now?.name === "vote" && !now.done) return now.update();
  if (state.vote) return open("vote", `${seq}:${state.vote.n}`);
  open(after, seq);
}

// ---------- bucăți comune ----------

const top = (title, back, extra = "") => `<header class="top"><button ${back} aria-label="Înapoi">${ICON.back}</button><h1>${title}</h1>${extra}</header>`;
const EXIT = `<button class="exit" type="button" aria-label="Ieși din cameră">${ICON.exit}</button>`;

function greet(ctx, button, rest) {
  replay(button, "jump");
  const svg = $(".guy", button);
  mood(svg, "shout");
  ctx.after(680, () => mood(svg, rest));
}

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
const verdict = (c) => (c.voted == null ? VERDICT[c.status](c) : c.voted ? "Acceptat prin vot" : "Respins prin vot");
const WHY = { 20: "singurul corect", 10: "diferit de ceilalți", 5: "la fel cu altcineva" };
const written = (c) => c.value.trim();
/** Forma pe care o judecă dicționarul: cea corectată, dacă a fost corectată. */
const judged = (c) => (c.status === "corrected" ? c.name : written(c));

// ---------- ecrane ----------

const screens = {
  home(ctx) {
    const crowd = [5, 7, 3, 8, 6, 1, 4, 9, 0, 2];
    ctx.el.innerHTML = `<button class="about" type="button">Despre joc</button><button class="meBtn nameBtn" aria-label="Schimbă numele">${ICON.me}<span>${esc(myName) || "Numele tău"}</span></button>${logo()}<div class="belt" aria-hidden="true"><div>${[0, 1].map(() => CATEGORIES.map((c) => `<span>${ICON[c.id]}${c.label}</span>`).join("")).join("")}</div></div>
      <div class="crowd" aria-hidden="true">${crowd.map((c, i) => `<button tabindex="-1" style="--i:${i}">${guy(c, i % 3 ? "happy" : "calm")}</button>`).join("")}</div><div class="bar split"><button class="new">Creează cameră</button><button data-view="join">Intră</button></div>`;
    ctx.on("click", ".nameBtn", () => { intent = null; show("name"); });
    ctx.on("click", ".new", () => begin({ create: true }));
    ctx.on("click", ".crowd button", (b) => greet(ctx, b, "win"));
    const look = (e) => {
      const a = app.getBoundingClientRect();
      ctx.el.style.setProperty("--lx", `${clamp(((e.clientX - a.left) / a.width - 0.5) * 9, -4, 4)}px`);
      ctx.el.style.setProperty("--ly", `${clamp(((e.clientY - a.top) / a.height - 0.5) * 9, -4, 4)}px`);
    };
    ctx.el.addEventListener("pointermove", look);
    ctx.el.addEventListener("pointerdown", look);
  },

  name(ctx) {
    const next = intent?.code ? `Intră în ${esc(intent.code)}` : intent?.create ? "Continuă" : "Salvează";
    ctx.el.innerHTML = `${top("Numele tău", 'data-view="home"')}<form><label for="name">Așa te văd ceilalți jucători</label><input id="name" maxlength="${MAX_NAME}" value="${esc(myName)}" placeholder="Scrie-l aici" autocomplete="nickname" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" /><div class="watchers" aria-hidden="true">${[8, 4, 1, 3, 7].map((c) => `<span>${guy(c, "happy")}</span>`).join("")}</div><div class="bar"><button>${next}</button></div></form>`;
    const input = ctx.$("input"), button = ctx.$(".bar button");
    const check = () => { button.disabled = !input.value.trim(); };
    ctx.on("input", "input", check);
    check();
    ctx.on("submit", "form", (_, e) => {
      e.preventDefault();
      const name = input.value.replace(/\s+/g, " ").trim();
      if (!name) return;
      myName = store("tomapan_name", name);
      if (intent) begin(intent); else show("home");
    });
    if (!myName) input.focus({ preventScroll: true });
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
    ctx.el.innerHTML = `${top("Camera", 'class="exit"', '<button class="chip">Regulile</button>')}<div class="code"><strong aria-label="Codul camerei ${[...code].join(" ")}">${code.slice(0, 3)}<br>${code.slice(3)}</strong><button class="qr" aria-label="Mărește codul QR"><img src="/api/rooms/${code}/qr.svg" alt="Cod QR cu linkul camerei" /></button></div><button class="invite">Trimite invitația</button><div class="arena"></div><p class="wait"></p><div class="bar"><button class="go"></button></div>`;
    const arena = ctx.$(".arena"), mates = new Map();
    ctx.on("click", ".mate", (b) => greet(ctx, b, "happy"));
    ctx.on("click", ".qr", (b) => b.classList.toggle("open"));
    ctx.on("click", ".invite", invite);
    ctx.on("click", ".chip", () => { editing = true; route(); });
    ctx.on("click", ".go", () => send("start"));
    const update = () => {
      const { players, settings } = state, n = players.length;
      for (const [id, b] of mates) if (!players.some((p) => p.id === id && p.char === b.char)) { b.remove(); mates.delete(id); }
      for (const p of players) {
        let b = mates.get(p.id);
        if (!b) {
          b = html(`<button class="mate">${guy(p.char, "happy")}<span></span></button>`);
          b.char = p.char;
          arena.append(b);
          mates.set(p.id, b);
        }
        $("span", b).textContent = p.id === me ? "Tu" : p.name;
        b.classList.toggle("off", !p.online);
        b.setAttribute("aria-label", `${p.name}${p.id === state.host ? ", gazda" : ""}${p.online ? "" : ", deconectat"}`);
        const crown = $(".crown", b);
        if (p.id !== state.host) crown?.remove();
        else if (!crown) b.prepend(html(CROWN));
      }
      arena.dataset.n = n > 6 ? "many" : n > 4 ? "mid" : "few";
      const enough = onlineCount() >= MIN_PLAYERS;
      const line = `<b>${esc(Object.entries(OPTION).map(([k, o]) => o.text(settings[k])).join(", "))}</b>${enough ? `${n} jucători. Atinge un personaj ca să-l saluți.` : "Mai trebuie cel puțin un jucător."}`;
      if (ctx.line !== line) ctx.$(".wait").innerHTML = ctx.line = line;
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
      send("stop", { answers: draft.answers });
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

  results(ctx) {
    const cats = state.categories.map(catOf), { results } = state, mine = results.players.some((p) => p.id === me);
    ctx.el.innerHTML = `<div class="view"><div class="track">${["me", ...cats].map((c, i) => `<section class="scroll">${EXIT}<h2>${i ? c.label : mine ? 'Ai luat <b class="n">0</b> <span></span>' : `Runda cu litera ${results.letter}`}</h2><ul class="${i ? "versus" : "own"}"></ul></section>`).join("")}</div></div><nav class="tabs" aria-label="Categorii"><button data-i="0">${mine ? "Tu" : "Tot"}</button>${cats.map((c, i) => `<button data-i="${i + 1}">${ICON[c.id]}</button>`).join("")}</nav><div class="bar"><button class="ready">Vezi clasamentul</button></div>`;
    const track = ctx.$(".track"), area = ctx.$(".view"), tabs = ctx.$$(".tabs button"), lists = ctx.$$("ul");
    const turn = (i, instant) => {
      page = clamp(i, 0, cats.length);
      if (instant) track.style.transition = "none";
      track.style.transform = `translateX(${-100 * page}%)`;
      if (instant) { void track.offsetWidth; track.style.transition = ""; }
      tabs.forEach((t, k) => t.setAttribute("aria-current", k === page));
      [...track.children].forEach((s, k) => { s.inert = k !== page; });
    };
    const contestOf = (cat, cell) => state.contests.find((c) => c.cat === cat && c.id === cell.id);

    const ownRow = (c, i) => {
      const x = state.results.cells[c.id][me];
      if (!x) return `<li><button data-i="${i + 1}"><span class="tile">${ICON[c.id]}</span><span class="t"><em>${c.label}</em></span></button></li>`;
      const text = verdict(x);
      return `<li class="p${x.points}" style="--i:${i}"><button data-i="${i + 1}"><span class="tile">${ICON[c.id]}</span><span class="t"><em>${esc(written(x)) || "nimic"}</em>${text === "Corect" || x.status === "empty" ? "" : `<small>${esc(text)}</small>`}</span><b>${x.points}</b></button></li>`;
    };
    const row = (cat) => (p, i) => {
      const x = state.results.cells[cat][p.id], contest = x.status !== "empty" && contestOf(cat, x);
      const side = x.status === "empty" ? "" : contest ? `<i>${contest.result ? `${contest.result.yes} la ${contest.result.no}` : "La rând"}</i>`
        : mine ? `<button class="contest" data-cat="${cat}" data-id="${esc(x.id)}">${x.points ? "Contestă" : "La vot"}</button>` : "";
      return `<li class="p${x.points}" style="--i:${i}">${guy(p.char, x.points >= 10 ? "win" : x.points ? "happy" : "worry")}<span class="t"><small>${nameOf(p)}</small><em>${esc(written(x)) || "nimic"}</em><small class="v">${esc(verdict(x))}${x.points ? `, ${WHY[x.points]}` : ""}</small></span>${side || "<i></i>"}<b>${x.points}</b></li>`;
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
    turn(page, true);

    let sx = null, sy = 0;
    area.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    area.addEventListener("touchend", (e) => {
      if (sx == null) return;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      sx = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) turn(page + (dx < 0 ? 1 : -1));
    });
    ctx.on("click", "[data-i]", (b) => turn(Number(b.dataset.i)));
    ctx.on("click", ".contest", (b) => send("contest", { cat: b.dataset.cat, id: b.dataset.id }));
    ctx.on("click", ".ready", () => { after = "standings"; route(); });
    return update;
  },

  vote(ctx) {
    const { n } = state.vote, contest = state.contests[n], { cat } = contest, label = catOf(cat).label;
    const row = state.results.cells[cat], authors = state.results.players.filter((p) => row[p.id].id === contest.id), x = row[authors[0].id];
    const eligible = state.vote.voters.includes(me), fixed = x.status === "corrected";
    const who = authors.some((p) => p.id === me) ? "răspunsul tău" : `${fixed ? "" : "zice "}${esc(listNames(authors.slice(0, 2).map((p) => p.name)))}${authors.length > 2 ? ` și încă ${authors.length - 2}` : ""}`;
    ctx.el.innerHTML = `<header class="vh"><span class="tile">${ICON[cat]}</span><h1>Merge la ${label.toLowerCase()} cu ${state.results.letter}?</h1><strong role="timer"></strong></header><div class="fuse"><i></i></div><div class="sign"><b>${esc(judged(x))}</b></div><div class="by">${authors.slice(0, 3).map((p) => guy(p.char, "worry")).join("")}<span>${who}${fixed ? `, scris „${esc(written(x))}”` : ""}</span><a href="https://www.google.com/search?q=${encodeURIComponent(`${judged(x)} ${label}`)}" target="_blank" rel="noopener noreferrer">${ICON.search}Google</a></div>
      <div class="urn" aria-hidden="true"></div><p class="tally" role="status"></p><div class="ring2"><button class="no" data-bleed><span>Respinge</span><b></b></button><button class="yes" data-bleed><span>Acceptă</span><b></b></button></div>`;
    const sign = ctx.$(".sign b"), urn = ctx.$(".urn"), tally = ctx.$(".tally"), buttons = ctx.$$(".ring2 button");
    fitText(sign, 74, 22, () => ctx.el.clientWidth - 34);
    let over = false;

    const finish = ({ yes, no }) => {
      over = true;
      const won = yes > no, lostVote = yes < no;
      ctx.$(".yes b").textContent = yes;
      ctx.$(".no b").textContent = no;
      ctx.el.classList.remove("last", "voted", "saidYes", "saidNo");
      ctx.el.classList.add("over", won ? "won" : lostVote ? "lost" : "tie");
      if (won) ctx.$(".yes span").textContent = "Acceptat";
      if (lostVote) ctx.$(".no span").textContent = "Respins";
      tally.textContent = won ? "Punctajul s-a refăcut" : lostVote ? "Rămâne fără puncte" : yes ? "Egalitate, rămâne cum a fost" : "Niciun vot, rămâne cum a fost";
      ctx.$$(".by .guy").forEach((g) => mood(g, won ? "win" : "worry"));
      shake(ctx.el, true);
      // Dacă urmează alt vot, timpul lui curge deja: verdictul stă mai puțin pe ecran.
      ctx.after(state.vote ? 1200 : 2300, () => {
        screen().done = true;
        after = "results";
        page = state.categories.indexOf(cat) + 1;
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
    const rank = state.standings, winners = rank.filter((p) => p.rank === 1), solo = winners.length === 1, order = [1, 0, 2].filter((i) => rank[i]);
    ctx.el.innerHTML = `<div class="rays" aria-hidden="true" data-bleed></div><canvas class="conf" aria-hidden="true"></canvas><header class="ph"><h1>${solo ? nameOf(winners[0]) : "Egalitate"}</h1><p>${solo ? (winners[0].id === me ? "Ai câștigat" : "a câștigat") : `${esc(listNames(winners.map((p) => (p.id === me ? "Tu" : p.name)).sort((a, b) => (b === "Tu") - (a === "Tu"))))},`} cu ${winners[0].score} ${points(winners[0].score)}</p></header><div class="stand">${order.map((i) => rank[i]).map((p) => `<div class="pil k${p.rank - 1}" style="--t:${TINT[p.char]}">${p.rank === 1 ? CROWN : ""}${guy(p.char, p.rank === 1 ? "win" : "happy")}<div class="block"><b>${p.rank}</b><span>${solo && p.rank === 1 ? "" : nameOf(p)}</span><small>${p.score}</small></div></div>`).join("")}</div>
      <ol class="fans">${rank.slice(3).map((p, i) => `<li style="--i:${i}">${guy(p.char, "happy")}<span>${p.rank}. ${nameOf(p)}</span><small>${p.score}</small></li>`).join("")}</ol><div class="bar split"><button class="again"></button><button class="exit2">Acasă</button></div>`;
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
    };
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
  // După refresh revenim direct în camera în care eram; un link nou cere confirmarea numelui.
  if (myName && urlCode === store("tomapan_room")) enter(urlCode);
  else show("name");
} else {
  show("home");
  if (urlCode) note("Linkul nu are un cod de cameră valid.");
}
