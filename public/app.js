import { CATEGORIES, CHARACTERS, MAX_NAME, PASSWORD, REACTIONS, USERNAME, cleanName } from "./shared/rules.js";
import { GAMES, defaults, playable } from "./shared/games.js";
import { connect } from "./net.js";
import { ICON, TINT } from "./art.js";
import { $, $$, app, calm, clamp, esc, fitText, html, mount, screen, shake } from "./ui.js";
import { COLOR, SOON, about, accentOf, band, bigLogo, closeSheet, colorOf, drawSheet, fieldOf, head, label, morph, on, openSheet, playersOf, row, sceneOf, sheetHead, smallLogo, wipe } from "./arcade.js";
import { face, glance, guy3d, hop, pose, react, tap } from "./guy3d.js";
import { greet, pager, top } from "./flat.js";
import { socialKit } from "./social.js";
import { factsOf, forget, statsScreens } from "./stats.js";
import { keepUpdated } from "./pwa.js";
import { partyBand, partyKit } from "./party.js";
import * as classic from "./games/classic.js";
import * as fulger from "./games/fulger.js";
import * as unic from "./games/unic.js";
import * as maraton from "./games/maraton.js";
import * as bomba from "./games/bomba.js";
import * as supravietuire from "./games/supravietuire.js";
import * as ultimul from "./games/ultimul.js";
import * as telepatie from "./games/telepatie.js";
import * as lant from "./games/lant.js";
import * as licitatie from "./games/licitatie.js";
import * as alfabet from "./games/alfabet.js";
import * as ghiceste from "./games/ghiceste.js";

/** Interfața fiecărui joc jucabil: `create(kit)` face ecranele partidei, `OPTIONS` și `summary` descriu regulile alese de gazdă. */
const UI = { classic, fulger, unic, maraton, bomba, supravietuire, ultimul, telepatie, lant, licitatie, alfabet, ghiceste };

let net = null;
let me = null;
let state = null;
let hello = null; // răspunsul camerei la intrare, dat jocului odată cu prima stare
let clockOffset = -Infinity; // ora serverului − ora telefonului

// Ce ține doar de acest telefon, nu de cameră.
let view = "welcome"; // ecranul dinaintea camerei: welcome, home, arcade, card, name, join, login, signup, profile, settings, password, stats, game, friends, find
let intent = null; // ce urmează după nume: { code } sau { create: true, party }
let creating = false;
let card = "classic"; // jocul din prezentarea deschisă
let pick = null; // jocul ale cărui reguli se aleg în prezentare
let rules = null; // regulile alese
let newRoom = false; // camera tocmai creată primește regulile alese la primul mesaj
let choosing = false; // jucătorul își schimbă personajul din lobby
let introduced = false; // introducerea se vede o singură dată la o deschidere
let fresh = false; // cont abia creat: urmează alegerea personajului
let scrolled = 0; // cât era derulată lista de jocuri
let waitTimer = null;
let offline = false; // serverul nu răspunde; se vede doar când nu suntem deja într-o cameră

const serverNow = () => Date.now() + clockOffset;
const self = () => state.players.find((p) => p.id === me);
const isHost = () => state.host === me;
const onlineCount = () => state.players.filter((p) => p.online).length;
const nameOf = (p) => (p.id === me ? "Tu" : esc(p.name));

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
  if ("user" in data) { user = data.user; if (user) remember(); social.account(); }
  return data;
}
/** Prietenii, prezența și invitațiile. Jocul merge și fără ele. */
const social = socialKit({
  api, show, user: () => user, char: () => face0(), note, ask,
  room: () => state && { code: state.code, playing: state.party?.run ? !state.party.run.over : !["lobby", "finished"].includes(state.phase), users: state.players.map((p) => p.user) },
  inviteTo: (id) => state?.phase === "lobby" && net?.send({ t: "invite", user: id }),
  enterRoom: (code) => { screen().el.inert = true; net?.send({ t: "leave" }); reset(); intent = null; enter(code); },
});
/** Întreabă serverul cine suntem. Fără conturi se joacă în continuare ca invitat; fără server, deloc. */
let known = Boolean(store("tomapan_known") || myName); // a mai intrat aici: Home se deschide direct
const remember = () => { known = true; store("tomapan_known", "1"); };
const probe = () => api("GET", "").then(() => { offline = false; }, (e) => { offline = e.status === undefined; });
const loaded = probe();
addEventListener("offline", () => { offline = true; route(); });
addEventListener("online", () => probe().then(route));
const updates = keepUpdated(() => !net && view === "home" && !$("dialog[open]"));

/** Cu ce intră în cameră: profilul contului sau numele și personajul de pe acest telefon. */
const myself = () => user ?? { name: myName, char: look.char };
const face0 = () => myself().char ?? 6;
/** Unde duce „înapoi” din autentificare. */
const landing = () => (known ? "home" : "welcome");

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
  const at = (sel) => e.target.closest(sel);
  if (at(".exit")) ask("Ieși din cameră?", "Ies", exitRoom);
  if (at(".about")) $("#about").showModal();
  if (at(".guest")) { remember(); show("home"); }
  if (at("[data-tap]")) tap($(".g", at("[data-tap]")));
  const go = at("[data-view]"), game = at("[data-card]");
  if (go) { if (go.dataset.view === "home") intent = null; show(go.dataset.view); }
  if (game) { card = game.dataset.card; show("card"); }
});

// ---------- intrare și ieșire ----------

/** Anunțul vechi nu trece pe ecranul următor; cine are ceva de spus o face după `show`. */
function show(name) {
  // Cu o parolă temporară se poate doar alege una nouă sau ieși din cont.
  view = user?.temporary && !["login", "welcome"].includes(name) ? "password" : name;
  note("");
  route();
  updates.apply();
}

/** Fără nume nu se intră nicăieri: îl cerem o singură dată, apoi continuăm. */
async function begin(next) {
  intent = next;
  await loaded;
  if (!myself().name) return show("name");
  if (next.create) return openRoom(next.party);
  enter(next.code);
}

function reset() {
  net?.close();
  net = me = state = hello = null;
  newRoom = choosing = lost = false;
  for (const game of Object.values(games)) game.reset();
  party.reset();
  clearTimeout(waitTimer);
  waitTimer = null;
  if ($("#ask").open) $("#ask").close();
  closeSheet();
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
    path: `/api/rooms/${code}/ws`, hello: { t: "join", v: 8, token, name: myself().name, look: user ? { char: user.char } : look },
    onMessage,
    onOnline: (ok) => {
      lost = !ok && Boolean(state);
      showNote();
      if (ok) offline = false;
      else if (!state) { offline = true; route(); }
    },
    onClosed: (reason, closed) => {
      const inside = Boolean(state);
      reset();
      intent = { code };
      show(closed === 4005 ? "name" : inside ? "home" : "join");
      note(reason || "Conexiunea s-a închis.");
    },
  });
  route();
}

async function openRoom(forParty = false) {
  if (creating) return;
  creating = true;
  screen().update?.();
  try {
    const res = await fetch("/api/rooms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(forParty ? { mode: null, party: true } : { mode: pick }) });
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
    hello = msg;
    clockOffset = -Infinity;
    return;
  }
  if (msg.t === "react") return screen().el.react?.(msg);
  if (msg.t === "invited") return social.invited(msg);
  if (msg.t !== "state") return games[state?.mode]?.message(msg);
  const before = state;
  state = msg;
  // Mesajul care a călătorit cel mai puțin dă ora cea mai exactă; așa nici animațiile nu tresar la fiecare mesaj.
  clockOffset = Math.max(clockOffset, msg.now - Date.now());
  // Doar la prima intrare: după refresh, personajul din cameră poate fi altul pentru că așa a ales.
  if (!before && msg.phase === "lobby" && msg.code !== store("tomapan_room") && myself().char != null && self().char !== myself().char) note("Personajul tău e deja luat. Atinge-l pe cel primit ca să alegi altul.");
  if (before && (before.phase !== msg.phase || (msg.phase === "party" && before.seq !== msg.seq))) { note(""); closeSheet(); }
  if (before && before.host !== me && msg.host === me) note("Acum ești gazda camerei.");
  store("tomapan_room", msg.code);
  if (newRoom && msg.phase === "lobby" && isHost()) {
    newRoom = false;
    if (msg.party) send("party", { settings: party.settings() });
    else if (msg.mode && rules) send("settings", { settings: rules });
  }
  const game = games[msg.mode];
  if (hello) game?.welcome(hello);
  hello = null;
  game?.update(msg, before, me);
  route();
  party.arrived();
  drawSheet();
  social.drawKnock();
}

const send = (t, extra) => {
  if (!net?.send({ t, seq: state.seq, ...extra })) note("Nu ești conectat. Încearcă din nou imediat.");
};

/** Partida fiecărui joc, cu ecranele și starea ei de pe telefon. */
const games = Object.fromEntries(Object.entries(UI).map(([mode, ui]) => [mode, ui.create({
  send, note, ask, route, exitRoom, changeGame, serverNow, self, isHost, nameOf, social, user: () => user, post: (msg) => net?.send(msg), skip: () => party.skip(),
})]));
/** Turneul Party: ce se vede între jocuri. */
const party = partyKit({ state: () => state, me: () => me, send, note, ask, route, serverNow, isHost, create: () => begin({ create: true, party: true }), creating: () => creating });

document.addEventListener("visibilitychange", () => { if (document.hidden) games[state?.mode]?.save(); });

// ---------- ce ecran se vede ----------

/** Cât de adânc e un ecran: spre unul mai puțin adânc se merge înapoi. */
const DEPTH = { welcome: 0, home: 1, arcade: 2, party: 2, join: 2, profile: 2, login: 2, signup: 2, card: 3, friends: 3, settings: 3, find: 4, password: 4, admin: 4, lobby: 5, name: 6 };
function turn(old, now, done) {
  if (![old, now].every((x) => x.el.classList.contains("ecran"))) return false;
  const opening = now.name === "card";
  if (opening !== (old.name === "card") && (opening ? old : now).name === "arcade") {
    const [list, cover] = opening ? [old.el, now.el] : [now.el, old.el];
    if (morph(old.el, now.el, $(`[data-band="${card}"]`, list), $(".coperta", cover), COLOR[card], opening, done)) return true;
  }
  // Categoria votată devine planșa rundei.
  const won = old.name === "choose" && ["marathon", "arena"].includes(now.name) && $(".castiga", old.el);
  if (won && morph(old.el, now.el, won, $(".plansa", now.el), won.style.getPropertyValue("--c"), true, done)) return true;
  // După nume se merge mai departe, chiar dacă ecranul următor stă, de obicei, mai sus.
  const onward = old.id === "name:" && ["lobby", "wait"].includes(now.name);
  wipe(old.el, now.el, done, !onward && DEPTH[now.name] < DEPTH[old.name]);
  return true;
}

function open(name, key = "", cut = false) {
  const id = `${name}:${key}`;
  if (screen()?.id === id) return screen().update?.();
  mount(id, name, own[name] ? (ctx) => { ctx.el.classList.add("ecran"); return own[name](ctx); } : flat[name] ?? games[state.mode].screens[name], cut, turn);
}

function route() {
  if (offline && !state && (net || ["home", "welcome"].includes(view))) return open("offline");
  if (!net) return open(view, view === "card" ? card : "");
  if (!state) {
    if (screen()?.name === "offline") return open("wait");
    // Conectarea durează de obicei o clipă; ecranul de așteptare apare doar dacă întârzie.
    waitTimer ??= setTimeout(() => { if (net && !state) open("wait"); }, 600);
    return;
  }
  clearTimeout(waitTimer);
  if (state.phase === "lobby") return choosing ? open("name", "room") : open("lobby", state.code);
  choosing = false;
  const game = () => games[state.mode].route(open);
  if (state.party && ["party", "finished"].includes(state.phase)) return party.route(open, game);
  game();
}

// ---------- bucăți comune ----------

/** Rândul cu jocul camerei; atins, deschide lista de jocuri. */
const slot = (mode, { sub = about(mode), extra = "" }) => (mode ? band(mode, { attr: "data-pick", sub, extra })
  : `<button class="banda" type="button" data-pick style="--c:#fff"><span class="fata"><span class="txt"><b class="tt">Niciun joc încă</b><small>${esc(sub)}</small></span><img src="/img/obj/intrebare.webp" alt="">${extra}</span></button>`);

/** Regulile pe care le poate schimba gazda, cu valorile alese apăsate. */
const options = (mode, values) => Object.entries(UI[mode].OPTIONS).map(([k, { name, text }]) => {
  const { options: all, many } = GAMES[mode].settings[k], left = many && all.filter((v) => !values[k]?.includes(v)); // la o listă de scos, apăsate sunt cele rămase
  return `<div class="setare${many ? " domenii" : all.length > 7 ? " multe" : ""}" role="group" aria-label="${name}"><span>${name}</span><div>${all.map((v) => `<button type="button" data-set="${k}" data-v="${v}" aria-pressed="${many ? left.includes(v) : values[k] === v}"${many && left.length === 1 && left[0] === v ? " disabled" : ""}>${text(v)}</button>`).join("")}</div></div>`;
}).join("");
const valueOf = (b, mode, values) => {
  const { options: all, many } = GAMES[mode].settings[b.dataset.set], v = all.find((x) => String(x) === b.dataset.v), out = values[b.dataset.set] ?? [];
  return !many ? v : out.includes(v) ? out.filter((x) => x !== v) : [...out, v];
};

let choose = null; // ce se întâmplă cu jocul ales din listă
function gamesSheet(current, then) {
  choose = then;
  openSheet(() => `${sheetHead("Alege jocul")}<div class="curge lista">${Object.keys(GAMES).map((mode, i) => band(mode, { attr: `data-put="${mode}" aria-pressed="${mode === current}" ${playable(mode) ? "" : "disabled"}`, sub: playable(mode) ? about(mode) : "În curând", soon: false, lazy: i > 6, extra: mode === current ? `<span class="ales">${ICON.check}</span>` : "" })).join("")}</div>`, "Alege jocul", "foaie");
}
/** Gazda schimbă jocul, din lobby sau după podium; camera și jucătorii rămân. */
function changeGame() { gamesSheet(state.mode, (mode) => { if (mode !== state.mode || state.phase !== "lobby") send("mode", { mode }); }); }
/** Regulile jocului din lobby: gazda le schimbă, ceilalți le citesc. */
function rulesSheet() {
  if (!state.mode) return note(isHost() ? "Alege întâi un joc." : "Gazda nu a ales încă un joc.");
  openSheet(() => {
    if (!state?.mode) return "";
    const { mode, settings } = state;
    return `${sheetHead(`Regulile ${GAMES[mode].name}`)}<div class="curge corpul">${isHost() ? `<div class="setari">${options(mode, settings)}</div>` : `<p class="alese">${UI[mode].summary(settings)}</p>`}<ul class="reguli" style="--k:${accentOf(mode)}">${GAMES[mode].rules.map((x) => `<li>${x}</li>`).join("")}</ul></div>`;
  }, "Regulile", "foaie");
}
$("#sheet").addEventListener("click", (e) => {
  const put = e.target.closest("[data-put]"), set = e.target.closest("#sheet [data-set]");
  if (put) { closeSheet(); choose(put.dataset.put); }
  if (set) send("settings", { settings: { [set.dataset.set]: valueOf(set, state.mode, state.settings) } });
});
const dailySheet = () => openSheet(() => `${sheetHead("Provocarea zilei")}<div class="corpul"><p class="tare">Fiecare categorie are litera ei. Toată lumea primește în aceeași zi aceleași șapte.</p><ul class="sapte" aria-hidden="true">${CATEGORIES.map((c) => `<li>${ICON[c.id]}<b>?</b></li>`).join("")}</ul><p class="sters">Ai o singură încercare, iar la miezul nopții vine alta.</p></div><div class="bara"><button disabled>În curând</button></div>`, "Provocarea zilei", "foaie");

const shortPassword = (v) => (v.length < PASSWORD.min ? `Parola are cel puțin ${PASSWORD.min} caractere.` : "");
/**
 * Ecranele cu parolă. Personajul păzește intrarea: citește ce scrii, își acoperă ochii la parolă și spune ce nu a mers.
 * `blame` leagă un răspuns al serverului de câmpul vinovat; `other`: [ecran, text] pentru cine a greșit ușa.
 */
function gate(ctx, { title, back, other, color, char, hello, fields, go, blame = {}, submit, cheer, next }) {
  ctx.el.innerHTML = `<form class="tot" novalidate><div class="scena" style="${color ? on(color) : fieldOf(char)}">${head(title, `type="button" data-view="${back}"`)}${buddy(char)}</div><p class="zi" id="say" role="status"><span>${hello}</span></p>
    <div class="campuri">${user ? `<input hidden name="username" autocomplete="username" value="${esc(user.username)}" />` : ""}${fields.map((f) => `<div class="camp"><label for="${f.id}">${f.label}</label><input id="${f.id}" name="${f.id}" type="${f.secret ? "password" : "text"}" autocomplete="${f.auto}" maxlength="${f.secret ? PASSWORD.max : 20}" aria-describedby="say" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" />${f.secret ? `<button type="button" class="peep" aria-pressed="false" aria-label="Arată: ${f.label}">Arată</button>` : ""}</div>`).join("")}</div>
    ${other ? `<p class="mijloc"><button type="button" class="leg" data-view="${other[0]}">${other[1]}</button>${intent ? "" : ' <button type="button" class="leg guest">Joc fără cont</button>'}</p>` : ""}<div class="bara"><button>${label(go, "next")}</button></div></form>`;
  const g = ctx.$(".g"), say = ctx.$(".zi"), button = ctx.$(".bara button"), inputs = fields.map((f) => ctx.$(`#${f.id}`));
  let busy = false;
  const look = () => {
    const input = inputs.find((i) => i === document.activeElement);
    if (input && fields[inputs.indexOf(input)].secret) { face(g, input.type === "password" ? "hide" : "peek"); return glance(g, 0.5, 0.6, true); }
    face(g, "happy");
    glance(g, input ? (clamp(input.value.length / 14, 0, 1) * 1.6 - 0.8).toFixed(2) : 0, input ? 0.9 : 0, true);
  };
  const talk = (text, bad = false) => { $("span", say).textContent = text; say.classList.toggle("rau", bad); };
  const refuse = (text, i) => {
    talk(text, true);
    inputs.forEach((x, k) => x.setAttribute("aria-invalid", k === i));
    if (i != null) { inputs[i].focus(); inputs[i].select(); shake(inputs[i].parentNode); }
    face(g, "worry");
  };
  ctx.on("focusin", ".camp input", (i) => { if (!say.classList.contains("rau")) talk(fields[inputs.indexOf(i)].hint); look(); });
  ctx.on("focusout", ".camp input", () => ctx.after(60, () => { if (!busy && !say.classList.contains("rau")) look(); }));
  ctx.on("input", ".camp input", (i) => {
    inputs.forEach((x) => x.removeAttribute("aria-invalid"));
    talk(fields[inputs.indexOf(i)].hint);
    look();
  });
  // Fără asta, atingerea butonului ar închide tastatura înainte să se vadă parola.
  ctx.on("pointerdown", ".peep", (_, e) => e.preventDefault());
  ctx.on("click", ".peep", (b) => {
    const input = b.previousElementSibling, shown = input.type === "password";
    input.type = shown ? "text" : "password";
    b.textContent = shown ? "Ascunde" : "Arată";
    b.setAttribute("aria-pressed", shown);
    look();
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
      await submit(values);
      if (screen().el !== ctx.el) return;
      document.activeElement?.blur?.();
      talk(cheer());
      hop(g);
      face(g, "win");
      ctx.after(calm ? 900 : 620, next);
    } catch (e) {
      busy = button.disabled = false;
      if (screen().el === ctx.el) refuse(e.message, blame[e.status]);
      else note(e.message);
    }
  });
}

// ---------- ecrane ----------

const LOOKS = [[6, 15, 9.6], [7, 32.5, 10.4], [3, 50, 9.8], [9, 67.5, 10.4], [4, 85, 9.6], [5, 11, 0], [8, 30.5, -0.6], [2, 50, 0], [0, 69.5, -0.4], [1, 88.5, 0]]; // personaj, stânga, înălțime
const buddy = (c, o) => `<button class="atinge" type="button" data-tap aria-label="Salută personajul">${guy3d(c, "happy", { size: "big", ...o })}</button>`;
/** Personajul mare schimbat pe loc; cel nou intră din partea din care a fost ales. */
function swap(scene, char, from) {
  const next = html(guy3d(char, "happy", { size: "big" }));
  $(".g", scene).replaceWith(next);
  scene.style.cssText = fieldOf(char);
  if (from && !calm) $(".corp", next).animate([{ transform: `translateX(${from * 22}%) scale(.94)`, opacity: 0.2 }, { transform: "none", opacity: 1 }], { duration: 200, easing: "cubic-bezier(.2,.9,.3,1)" });
}

const own = {
  ...social.screens,
  ...party.screens,

  /** Prima deschidere: gașca iese din întuneric, apoi se alege cum se intră. O atingere sare peste introducere. */
  welcome(ctx) {
    ctx.el.classList.add("bv");
    ctx.el.innerHTML = `<div class="cer"></div><div class="cer2"></div><div class="sigla">${bigLogo()}</div><div class="gasca" aria-hidden="true">${LOOKS.map(([c, x, y]) => guy3d(c, "happy", { style: `left:${x}%;translate:-50% 0;bottom:calc(${y}cqh + ${(x - 50) * 0.0524}cqw - 1.2cqh)`, look: [((50 - x) / 90).toFixed(2), 0] })).join("")}</div>
      <div class="jos"><button class="lespede" data-view="login"><span>Intră în cont</span>${ICON.next}</button><button class="lespede" style="--c:#fff" data-view="signup"><span>Creează cont</span>${ICON.plus}</button><button class="leg guest">Joacă fără cont</button></div>`;
    if (calm || introduced) return;
    introduced = true;
    const all = ctx.$$(".g");
    ctx.$$(".ey").forEach((e, i) => e.style.setProperty("--i", i % 9));
    ctx.el.classList.add("intro");
    const look = (x, y) => all.forEach((g) => glance(g, x, y));
    const steps = [ctx.after(330, () => look(0.9, 0)), ctx.after(640, () => look(-0.6, -0.5)), ctx.after(1150, () => all.forEach((g, i) => ctx.after(i * 28, () => { glance(g, ...g.dataset.look.split(",")); tap(g); }))), ctx.after(2000, () => end())];
    const end = () => { steps.forEach(clearTimeout); ctx.el.classList.remove("intro"); ctx.el.removeEventListener("pointerdown", end, true); };
    ctx.el.addEventListener("pointerdown", end, true);
  },

  login(ctx) {
    gate(ctx, {
      title: "Intră în cont", back: intent ? "name" : landing(), other: ["signup", "Nu am cont"], color: "#c6ff1a",
      char: face0(), hello: "Bine ai revenit.", go: "Intră", blame: { 401: 1 },
      fields: [
        { id: "username", label: "Username", auto: "username", hint: "Username-ul, nu numele din joc.", empty: "Scrie username-ul." },
        { id: "password", label: "Parola", secret: true, auto: "current-password", hint: "Nu mă uit.", empty: "Scrie și parola." },
      ],
      submit: ([username, password]) => api("POST", "/login", { username, password }),
      cheer: () => `Salut, ${user.name}!`, next: () => (user.temporary ? show("password") : intent ? begin(intent) : show("home")),
    });
  },

  signup(ctx) {
    gate(ctx, {
      title: "Cont nou", back: intent ? "name" : landing(), other: ["login", "Am deja cont"], color: "#7a4dff",
      char: look.char ?? 0, hello: "Username și parolă, atât.", go: "Creează contul", blame: { 409: 0 },
      fields: [
        { id: "username", label: "Username", auto: "username", hint: "Cu el intri în cont. Numele din joc îl schimbi oricând.", empty: "Alege un username.",
          check: (v) => (USERNAME.test(v) ? "" : "3–20 de caractere: litere fără diacritice, cifre, punct, cratimă sau _.") },
        { id: "password", label: "Parola", secret: true, auto: "new-password", hint: `Minim ${PASSWORD.min} caractere. Nu cerem email, deci ține-o minte.`, empty: "Alege o parolă.",
          check: (v, [username]) => shortPassword(v) || (v.toLowerCase() === username.toLowerCase() ? "Parola nu poate fi la fel ca username-ul." : "") },
      ],
      submit: ([username, password]) => api("POST", "/signup", { username, password, char: look.char ?? Math.floor(Math.random() * CHARACTERS), name: myName }),
      cheer: () => "Gata. Acum alege cine ești.", next: () => { fresh = true; show("name"); },
    });
  },

  password(ctx) {
    const { temporary } = user;
    gate(ctx, {
      title: temporary ? "Alege parola" : "Schimbă parola", back: temporary ? "login" : "settings", char: user.char, hello: temporary ? "Ai intrat cu o parolă temporară. Alege una a ta." : "Celelalte dispozitive vor ieși din cont.", go: "Schimbă parola", blame: { 403: 0, 400: 1 },
      fields: [
        { id: "current", label: temporary ? "Parola temporară" : "Parola actuală", secret: true, auto: "current-password", hint: "Cea cu care intri acum.", empty: "Scrie parola actuală." },
        { id: "next", label: "Parola nouă", secret: true, auto: "new-password", hint: `Minim ${PASSWORD.min} caractere.`, empty: "Scrie parola nouă.", check: shortPassword },
      ],
      submit: ([current, next]) => api("POST", "/password", { current, next }),
      cheer: () => "Parola e schimbată.", next: () => { show(temporary ? "home" : "settings"); note("Celelalte dispozitive au ieșit din cont."); },
    });
  },

  home(ctx) {
    ctx.el.innerHTML = `<div class="acasa"><header class="cap"><button class="eu"></button><span class="sigla">${smallLogo()}</span><button class="ic pals">${ICON.friends}<span class="nr"></span></button><button class="ic" data-view="settings" aria-label="Setări">${ICON.gear}</button></header>
      <button class="banda joc-mare" style="${on("#ff6a1a")}" data-view="arcade" aria-label="Joacă: alege jocul"><span class="fata"><b class="gros">Joacă</b><img src="/img/scene/joaca.webp" alt=""><span class="porneste">${ICON.next}</span></span></button>
      <button class="banda petrecere" style="${on("#7a4dff")}" data-view="party" aria-label="Party: mai multe jocuri la rând"><span class="fata"><span class="txt"><b class="tt">Party</b><small>Mai multe jocuri, o singură cupă</small></span><img class="dr" src="/img/scene/party.webp" alt=""></span></button>
      <button class="banda cod" style="${on("#2f6bff")}" data-view="join"><span class="fata"><span class="txt"><b class="tt mare1">Am un cod</b><span class="casute" aria-hidden="true">${"<i></i>".repeat(6)}</span></span><img class="dr" src="/img/scene/cod.webp" alt=""></span></button>
      <button class="banda ultima daily" style="${on("#ffd21a")}"><span class="fata"><span class="txt"><b class="tt mare2">Provocarea<br>zilei</b>${SOON}</span><img class="dr" src="/img/scene/zilnic.webp" alt=""></span></button></div>`;
    const eu = ctx.$(".eu"), pals = ctx.$(".pals"), nr = ctx.$(".nr");
    let drawn = null;
    ctx.on("click", ".eu", async () => { intent = null; await loaded; show(user ? "profile" : "name"); });
    ctx.on("click", ".pals", async () => { intent = null; await loaded; if (user) return show("friends"); show("login"); note("Prietenii vin odată cu un cont."); });
    ctx.on("click", ".daily", dailySheet);
    const update = () => {
      const c = face0(), n = social.requests();
      if (drawn !== c) { eu.innerHTML = guy3d(drawn = c); eu.style.cssText = fieldOf(c); }
      eu.setAttribute("aria-label", user ? `Profilul tău, ${user.name}` : "Numele și personajul tău");
      nr.hidden = !n;
      nr.textContent = n || "";
      pals.setAttribute("aria-label", `Prieteni${social.summary() ? `, ${social.summary()}` : ""}`);
    };
    update();
    return update;
  },

  arcade(ctx) {
    ctx.el.innerHTML = `${head("Alege jocul", 'data-view="home"')}<div class="curge lista">${Object.keys(GAMES).map((m, i) => band(m, { cls: i % 2 ? "st" : "", lazy: i > 6 })).join("")}</div>`;
    const list = ctx.$(".lista");
    list.scrollTop = scrolled;
    list.addEventListener("scroll", () => { scrolled = list.scrollTop; }, { passive: true });
  },

  /** Prezentarea unui joc; la cele jucabile, și regulile camerei care se deschide de aici. */
  card(ctx) {
    const mode = card, g = GAMES[mode], open = playable(mode);
    if (open && pick !== mode) { pick = mode; rules = defaults(mode); }
    ctx.el.classList.add("joc", "intra-jos");
    ctx.el.innerHTML = `<div class="coperta" style="${colorOf(mode)}"><button class="inapoi" data-view="arcade" aria-label="Înapoi">${ICON.back}</button><h1 class="gros">${g.name.replaceAll(" ", "<br>")}</h1>${sceneOf(mode)}</div>
      <div class="curge"><div class="fisa" style="--k:${accentOf(mode)}">${open ? "" : `<p class="stare3">${SOON}</p>`}<p>${g.long}</p><div class="cifre"><div><b class="tt">${playersOf(g)}</b><span>jucători</span></div><div><b class="tt">${g.minutes} min</b><span>o partidă</span></div></div>${open ? '<div class="setari"></div>' : ""}<ul class="reguli">${g.rules.map((x) => `<li>${x}</li>`).join("")}</ul></div></div>
      <div class="bara">${open ? `<button class="ok">${label("Deschide camera", "next")}</button>` : '<button disabled>Încă lucrăm la el</button>'}</div>`;
    ctx.$$(".fisa>*").forEach((e, i) => e.style.setProperty("--i", i));
    const title = ctx.$(".gros"), room = ctx.el.clientWidth - 62, two = g.name.includes(" ");
    let px = Math.min(two ? 46 : 80, ctx.el.clientHeight * 0.1);
    do title.style.fontSize = `${px}px`; while (title.offsetWidth > room && --px > 20);
    ctx.$(".coperta img").style.height = `calc(100% - ${title.offsetHeight + 58}px - var(--sa) - var(--d)*.5)`;
    if (!open) return;
    const paint = () => { ctx.$(".setari").innerHTML = options(mode, rules); };
    ctx.on("click", "[data-set]", (b) => { rules[b.dataset.set] = valueOf(b, mode, rules); paint(); ctx.$(`[data-set="${b.dataset.set}"][data-v="${b.dataset.v}"]`).focus({ preventScroll: true }); });
    ctx.on("click", ".ok", () => begin({ create: true }));
    paint();
    return () => { ctx.$(".ok").disabled = creating; };
  },

  /** Numele și personajul: ale invitatului, înainte de cameră, sau ale contului. Din lobby, doar personajul, cu cele ocupate marcate. */
  name(ctx) {
    const live = Boolean(state), account = !live && user, chosen = fresh, next = live || account ? "Gata" : intent?.code ? `Intră în ${esc(intent.code)}` : intent?.create ? "Deschide camera" : "Salvează";
    fresh = false;
    let char = live ? self().char : myself().char ?? Math.floor(Math.random() * CHARACTERS), drawn = char;
    ctx.el.innerHTML = `<form class="tot"><div class="scena" style="${fieldOf(char)}">${head(live || chosen ? "Alege personajul" : account ? "Editează profilul" : "Cine joacă?", live ? 'type="button" data-done' : `type="button" data-view="${account && !chosen ? "profile" : "home"}"`, live || account ? "" : '<button type="button" class="cip" data-view="login">Am cont</button>')}<button type="button" class="sageata st0" data-step="-1" aria-label="Personajul dinainte">${ICON.back}</button>${buddy(char)}<button type="button" class="sageata dr0" data-step="1" aria-label="Personajul următor">${ICON.next}</button></div>
      ${live ? "" : `<label class="nume-j pe-alb"><span>Nume</span><input id="name" maxlength="${MAX_NAME}" value="${esc(myself().name)}" placeholder="cum te strigă" autocomplete="nickname" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" /></label>`}
      <div class="alege" role="radiogroup" aria-label="Personajul tău">${Array.from({ length: CHARACTERS }, (_, c) => `<button type="button" role="radio" data-c="${c}" aria-label="Personajul ${c + 1}">${guy3d(c)}</button>`).join("")}</div><div class="bara"><button>${label(next, "check")}</button></div></form>`;
    const input = ctx.$("#name"), button = ctx.$(".bara button"), scene = ctx.$(".scena"), cast = ctx.$$(".alege button");
    const taken = (c) => live && state.players.some((p) => p.id !== me && p.char === c);
    const check = () => { button.disabled = Boolean(input) && !input.value.trim(); };
    const paint = (from) => {
      if (live) char = self()?.char ?? char;
      cast.forEach((b, c) => { b.setAttribute("aria-checked", c === char); b.disabled = taken(c); });
      if (drawn === char) return;
      swap(scene, char, from || Math.sign(char - drawn));
      drawn = char;
    };
    const pick = (c, from) => {
      if (c === char) return tap($(".g", scene));
      // Cu cont, alegerea din cameră e temporară; personajul preferat se schimbă doar din profil.
      if (!user) setLook({ char: c });
      if (live) return send("look", { look: { char: c } });
      char = c;
      paint(from);
    };
    const step = (d) => { let c = char; do c = (c + d + CHARACTERS) % CHARACTERS; while (taken(c)); pick(c, d); };
    ctx.on("click", ".alege button", (b) => pick(Number(b.dataset.c)));
    ctx.on("click", "[data-step]", (b) => step(Number(b.dataset.step)));
    let x0 = null;
    scene.addEventListener("pointerdown", (e) => { x0 = e.clientX; });
    scene.addEventListener("pointerup", (e) => { const d = x0 - e.clientX; if (x0 != null && Math.abs(d) > 40) step(Math.sign(d)); x0 = null; });
    const done = () => { choosing = false; route(); };
    ctx.on("click", "[data-done]", done);
    ctx.on("input", "#name", () => { check(); glance($(".g", scene), clamp(input.value.length / 8 - 1, -1, 1), 1); });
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
          if (intent) return begin(intent); // și când camera a cerut alt nume
          if (chosen) return show("home");
          show("profile");
          note("Profil salvat.");
        } catch (e) { note(e.message); check(); }
        return;
      }
      myName = store("tomapan_name", name);
      remember();
      setLook({ char });
      if (intent) begin(intent); else show("home");
    });
    return () => paint();
  },

  join(ctx) {
    ctx.el.innerHTML = `<form class="tot"><div class="scena" style="${on("#2f6bff")}">${head("Am un cod", 'type="button" data-view="home"')}${buddy(5, { look: [0, 1] })}</div><p class="zi" role="status"><span></span></p>
      <div class="cod-c"><div class="cells" aria-hidden="true">${"<i></i>".repeat(6)}</div><input id="code" aria-label="Codul camerei, șase caractere" maxlength="6" value="${esc(intent?.code)}" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go" /></div><p class="cod-p">Îl găsești sus, în camera prietenului tău.</p><div class="bara"><button disabled>${label("Intră", "next")}</button></div></form>`;
    const input = ctx.$("input"), cells = ctx.$$(".cells i"), g = ctx.$(".g"), say = ctx.$(".zi span");
    let before = -1;
    const draw = () => {
      input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const n = input.value.length;
      cells.forEach((c, i) => { const ch = input.value[i] ?? ""; if (c.textContent !== ch) c.textContent = ch; c.className = `${ch ? "plin" : ""} ${i === Math.min(5, n) ? "acum" : ""}`; });
      glance(g, (n / 3 - 0.9).toFixed(2), 1, true);
      ctx.$(".bara button").disabled = n < 6;
      ctx.$(".zi").classList.remove("rau");
      say.textContent = n < 6 ? "Șase caractere, de la gazdă." : "Gata, intrăm?";
      if (n === 6 && before < 6 && before >= 0) tap(g);
      before = n;
    };
    ctx.on("input", "input", draw);
    draw();
    ctx.on("submit", "form", (_, e) => {
      e.preventDefault();
      if (!/^[A-HJ-NP-Z2-9]{6}$/.test(input.value)) {
        say.textContent = "Codul nu are I, O, 0 și 1. Mai uită-te o dată.";
        ctx.$(".zi").classList.add("rau");
        return face(g, "worry", 1600);
      }
      input.blur();
      begin({ code: input.value });
    });
    ctx.after(calm ? 0 : 300, () => input.focus({ preventScroll: true }));
  },

  /** Panoul se descarcă doar pentru administrator; dreptul îl verifică serverul la fiecare cerere. */
  admin(ctx) {
    ctx.el.innerHTML = head("Administrare", 'data-view="settings"');
    import("./admin.js").then(({ panel }) => { if (ctx.el.isConnected && user?.admin) panel(ctx, { api, ask, note }); }, () => note("Panoul nu s-a putut încărca. Verifică internetul."));
  },

  wait(ctx) {
    ctx.el.innerHTML = `<div class="gol3">${guy3d(face0(), "calm", { size: "mid" })}<h1 class="tt">Mă conectez</h1><p role="status">Camera se deschide imediat.</p><button class="leg stop3">Renunță</button></div>`;
    ctx.on("click", ".stop3", exitRoom);
    const wave = () => { react(ctx.$(".g"), 0, 1500); ctx.after(3200, wave); };
    if (!calm) ctx.after(300, wave);
  },

  offline(ctx) {
    ctx.el.innerHTML = `<button class="cip" type="button">Renunță</button><div class="gol3"><button class="atinge" type="button" aria-label="Trezește personajul">${guy3d(6, "sleep", { size: "mid" })}</button><h1 class="tt">Fără semnal</h1><p role="status">TOMAPAN se joacă pe internet, cu ceilalți.<br>Când revine conexiunea, continui singur.</p></div><div class="bara"><button>${label("Reconectează-te")}</button></div>`;
    const button = ctx.$(".bara button"), g = ctx.$(".g");
    const retry = async () => { await probe(); if (screen().el === ctx.el) route(); };
    const again = () => ctx.after(5000, async () => { await retry(); again(); });
    again();
    ctx.on("click", ".atinge", () => { hop(g); face(g, "shout", 900); });
    ctx.on("click", ".cip", exitRoom);
    ctx.on("click", ".bara button", async () => {
      button.disabled = true;
      button.innerHTML = label("Caut semnal…");
      await retry();
      if (!offline) return;
      button.disabled = false;
      button.innerHTML = label("Reconectează-te");
      face(g, "worry", 1200);
    });
    const paint = () => { ctx.$(".cip").hidden = !net; };
    paint();
    return paint;
  },

  lobby(ctx) {
    const { code } = state;
    ctx.el.innerHTML = `${head("Camera", 'data-exit', '<button class="cip rules">Regulile</button>')}<div class="codul"><strong aria-label="Codul camerei ${[...code].join(" ")}">${code.slice(0, 3)}<br>${code.slice(3)}</strong><button class="qr3 pe-alb" aria-label="Mărește codul QR"><img src="/api/rooms/${code}/qr.svg" alt="Cod QR cu linkul camerei" /></button></div>
      <div class="duo"><button class="link">Trimite linkul</button>${user ? '<button class="call"></button>' : ""}</div><div class="slot"></div><div class="podea"></div><p class="nota" role="status"></p><div class="bara"><button class="go"></button></div>`;
    const floor = ctx.$(".podea"), go = ctx.$(".go"), letters = ctx.$(".codul strong");
    // Un cod cu litere late (W, M) nu are voie să împingă QR-ul în afara ecranului.
    fitText(letters, Math.round(Math.min(48, ctx.el.clientWidth * 0.122)), 26, () => ctx.el.clientWidth - 32 - ctx.$(".qr3").offsetWidth);
    const change = () => { choosing = true; note(""); route(); };
    const seatOf = (id) => ctx.$(`.loc[data-p="${CSS.escape(id)}"]`), guyOf = (id) => { const b = seatOf(id); return b && $(".g", b); };

    // Meniul acoperă doar codul camerei, ca personajele și reacțiile lor să rămână la vedere.
    let target = null, menu = null, menuDrawn = null, resting = false;
    const closeMenu = () => { menu?.remove(); target = menu = menuDrawn = null; };
    const drawMenu = () => {
      if (!target) return;
      const p = state.players.find((x) => x.id === target);
      if (!p) return closeMenu();
      const mine = p.id === me, known = user && p.user && p.user !== user.id, relation = known && social.relationTo(p.user), { char } = self();
      const str = `<header class="alb"><b class="tt">${mine ? "Tu" : esc(p.name)}</b>${mine ? '<button class="cip" data-do="change">Schimbă personajul</button>' : ""}${known ? '<button class="cip" data-do="person">Profil</button>' : ""}${known && relation === null ? '<button class="cip l" data-do="add">Adaugă</button>' : known && relation === "incoming" ? '<button class="cip l" data-do="accept">Acceptă</button>' : ""}<button class="x3" data-do="close" aria-label="Închide">${ICON.close}</button></header><ul>${REACTIONS.map((name, r) => `<li><button data-r="${r}">${pose(char, r)}<span>${name}</span></button></li>`).join("")}</ul>`;
      if (menuDrawn === str) return;
      menuDrawn = str;
      if (!menu) { menu = html('<section class="reactii" role="dialog"></section>'); ctx.el.append(menu); }
      menu.innerHTML = str;
      menu.setAttribute("aria-label", mine ? "Reacțiile tale" : p.name);
    };
    ctx.on("click", ".loc", (b) => {
      const again = target === b.dataset.p;
      closeMenu();
      tap($(".g", b));
      if (again) return;
      target = b.dataset.p;
      drawMenu();
    });
    ctx.el.addEventListener("click", (e) => { if (target && !e.target.closest(".reactii,.loc")) closeMenu(); });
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
    ctx.on("click", "[data-r]", (b) => {
      if (resting) return;
      if (!net?.send({ t: "react", r: Number(b.dataset.r), to: target })) return note("Nu ești conectat. Încearcă din nou imediat.");
      // Serverul primește cel mult o reacție la 0,9 s; butoanele se odihnesc la fel.
      resting = true;
      menu.classList.add("rest");
      ctx.after(950, () => { resting = false; menu?.classList.remove("rest"); });
    });
    /** Reacția ajunge la toți deodată, de la server. Cel vizat și cel care reacționează se privesc. */
    ctx.el.react = ({ id, r, to }) => {
      const g = guyOf(id), other = to && guyOf(to);
      if (!g) return;
      react(g, r);
      if (!other) return;
      const a = g.getBoundingClientRect(), z = other.getBoundingClientRect(), dx = z.left - a.left, dy = z.top - a.top, d = Math.hypot(dx, dy) || 1;
      glance(g, dx / d, dy / d);
      glance(other, -dx / d, -dy / d);
      ctx.after(1800, () => { for (const x of [g, other]) glance(x, ...x.dataset.look.split(",")); });
    };

    // Unu sau două rânduri: așezarea în care personajele ies mai mari, fără locuri mai înguste decât un deget.
    let known = null, floorDrawn = null;
    const seats = () => {
      const w = floor.clientWidth, h = floor.clientHeight, { players } = state, n = players.length;
      if (!h) return;
      const [gw, lw, rows, per] = (n <= 2 ? [1] : (w - 20) / n < 44 ? [2] : [1, 2]).map((rows) => {
        const per = Math.ceil(n / rows), lw = Math.min((w - 20 - (per - 1) * 4) / per, 176);
        return [Math.min(lw * 1.86, ((h - 8) / rows - 30 - per * lw * 0.039) * 1.2, 290), lw, rows, per];
      }).sort((a, b) => b[0] - a[0])[0];
      const key = JSON.stringify([w, h, state.host, players.map((p) => [p.id, p.name, p.char, p.online])]);
      if (key === floorDrawn) return;
      floorDrawn = key;
      const people = players.map((p) => ({
        name: p.id === me ? "Tu" : p.name, color: p.online ? TINT[p.char] : "#55544b", cls: `${p.id === me ? "eu" : ""} ${p.online ? "" : "offline"} ${known && !known.has(p.id) ? "nou" : ""}`,
        attr: `data-p="${esc(p.id)}" aria-label="${esc(p.name)}${p.id === state.host ? ", gazda" : ""}${p.online ? "" : ", deconectat"}"`,
        html: guy3d(p.char, p.online ? "happy" : "sleep", { size: "mid", crown: p.id === state.host, style: `--w:${gw}px` }),
      }));
      // O reacție în curs nu se pierde când intră cineva: personajele rămase își păstrează locul în pagină.
      const busy = new Map($$(".loc", floor).map((b) => [b.dataset.p, $(".g", b)]).filter(([, g]) => g.busy));
      floor.innerHTML = Array.from({ length: rows }, (_, i) => row(people.slice(i * per, (i + 1) * per), lw, gw)).join("");
      for (const [id, g] of busy) { const now = guyOf(id); if (now && now.dataset.c === g.dataset.c) { g.style.setProperty("--w", `${gw}px`); now.replaceWith(g); } }
      if (known) for (const p of players) if (!known.has(p.id)) tap(guyOf(p.id));
      known = new Set(players.map((p) => p.id));
    };
    const resized = new ResizeObserver(seats);
    resized.observe(floor);
    ctx.cleanup(() => resized.disconnect());

    ctx.on("click", "[data-exit]", () => ask("Ieși din cameră?", "Ies", exitRoom));
    ctx.on("click", ".qr3", () => openSheet(() => `${sheetHead("Scanează și intri")}<img class="qr-mare" src="/api/rooms/${code}/qr.svg" alt="Cod QR cu linkul camerei"><p class="tt cod-mare">${code}</p>`, "Codul QR al camerei", "foaie alb qr-foaie"));
    ctx.on("click", ".link", invite);
    ctx.on("click", ".call", social.openCall);
    ctx.on("click", ".rules", state.party ? party.configSheet : rulesSheet);
    ctx.on("click", "[data-pick]", () => (state.party ? party.configSheet() : isHost() ? changeGame() : note("Jocul îl alege gazda.")));
    ctx.on("click", ".go", () => send("start"));
    let slotDrawn = null, goDrawn = null;
    const update = () => {
      const { mode, players, host } = state, g = GAMES[mode], n = players.length, mine = isHost(), min = g?.players[0], max = g?.players[1];
      const change = mine ? `<span class="schimba">${mode || state.party ? "Schimbă" : "Alege"}</span>` : "";
      const now = state.party ? partyBand(state.party.settings, change) : slot(mode, { sub: g ? about(mode) : mine ? "Alegeți împreună" : `Alege gazda, ${players.find((p) => p.id === host)?.name ?? ""}`, extra: change });
      if (slotDrawn !== now) {
        ctx.$(".slot").innerHTML = now;
        if (slotDrawn && !calm) {
          ctx.$(".slot").firstChild.animate([{ clipPath: "polygon(0 var(--d),0 var(--d),0 100%,0 100%)" }, {}], { duration: 260, easing: "cubic-bezier(.2,.9,.3,1)" });
          $$(".loc .g", floor).forEach((x, i) => ctx.after(i * 45, () => tap(x)));
        }
        slotDrawn = now;
      }
      seats();
      ctx.$(".nota").textContent = state.party ? party.summary() : !g ? "Atinge un personaj ca să reacționezi." : UI[mode].summary(state.settings);
      const near = social.callable().length, call = ctx.$(".call");
      if (call) call.textContent = near ? `Cheamă prieteni: ${near}` : "Cheamă prieteni";
      const why = !mine ? "Pornește gazda" : state.party ? (onlineCount() < 2 ? (n < 2 ? "Party se joacă de la 2 jucători" : "Așteptăm să revină ceilalți") : party.why()) : !g ? "Alege un joc ca să începi" : onlineCount() < min ? (n < min ? `${g.name} se joacă de la ${min} jucători` : "Așteptăm să revină ceilalți") : n > max ? `${g.name} se joacă în cel mult ${max}` : state.pool === 0 ? "Nicio categorie: adaugă domenii din Reguli" : "";
      go.disabled = Boolean(why);
      if (goDrawn !== why) go.innerHTML = why ? esc(why) : label("Start", "next");
      goDrawn = why;
      drawMenu();
    };
    update();
    return update;
  },

  profile(ctx) {
    forget();
    const { id, name, username, char, createdAt } = user, day = new Date(createdAt).toLocaleDateString("ro", { day: "numeric", month: "long", year: "numeric" });
    ctx.el.classList.add("profil");
    ctx.el.innerHTML = `<div class="scena" style="${fieldOf(char)}">${head("", 'data-view="home"', `<button class="inapoi" data-view="settings" aria-label="Setări">${ICON.gear}</button>`)}<h2 class="numele tt">${esc(name)}</h2>${buddy(char, { look: [-0.4, 0] })}</div>
      <div class="curge"><p class="fas"><b>@${esc(username)}</b><span>din ${day}</span></p><div class="fapte"></div>
      <button class="banda poarta intai" style="${on("#ff6a1a")}" data-view="friends"><span class="fata"><span class="txt"><b class="tt">Prieteni</b><small></small></span><span class="sir"></span></span></button>
      <button class="banda poarta" style="${on("#2f6bff")}" data-view="stats"><span class="fata"><span class="txt"><b class="tt">Statistici</b><small>carieră, performanță, istoric</small></span><span class="sir trepte" aria-hidden="true">${[30, 24, 40, 19, 36].map((h, i) => `<i style="height:${h}px;background:${i % 2 ? "#fff" : "#c6ff1a"}"></i>`).join("")}</span></span></button></div><div class="bara"><button class="edit">${label("Editează")}</button></div>`;
    fitText(ctx.$(".numele"), Math.round(clamp(ctx.el.clientWidth * 0.14, 34, 52)), 24, () => ctx.el.clientWidth * 0.62);
    const facts = ctx.$(".fapte"), gang = ctx.$(".intai");
    facts.innerHTML = factsOf(null);
    api("GET", `/people/${id}`).then(({ stats }) => { if (ctx.el.isConnected) facts.innerHTML = factsOf(stats); }, () => { /* rămân liniuțele; Statisticile au reîncercarea lor */ });
    let drawn = null;
    const paint = () => {
      const near = [...social.online(), ...social.friends()].slice(0, 3), faces = [...new Set(near.map((p) => p.char))].map((c) => guy3d(c)).join("");
      $("small", gang).textContent = social.summary() || "caută, adaugă, cheamă la joc";
      if (drawn !== faces) $(".sir", gang).innerHTML = drawn = faces;
    };
    ctx.on("click", ".edit", () => { intent = null; show("name"); });
    paint();
    return paint;
  },
};

/** Ecranele rămase în desenul plat până la M7.3. */
const flat = statsScreens({ api, show, user: () => user, top, greet, pager, play: () => show("arcade") });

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
  // Cine a mai fost aici vede imediat Home; altfel așteptăm să aflăm dacă are deja un cont deschis.
  if (known) show("home");
  loaded.then(() => {
    if (user?.temporary && !net) show("password");
    if (!screen()) show(landing()); else if (!net && view === "home") route();
    if (urlCode) note("Linkul nu are un cod de cameră valid.");
  });
}
