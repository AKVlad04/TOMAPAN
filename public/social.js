// Prietenii pe telefon: legătura vie cu prezența, ecranele lor, fișa unui jucător și invitațiile primite.
import { ICON, TINT } from "./art.js";
import { $, app, calm, esc, screen } from "./ui.js";
import { X, closeSheet, drawSheet, fieldOf, head, label, openSheet, row as lineup, sheetHead, sheetOpen } from "./arcade.js";
import { guy3d, react, tap } from "./guy3d.js";
import { connect } from "./net.js";
import { factsOf, many, when } from "./stats.js";
import { GAMES } from "./shared/games.js";

/** Etajele, de la cei mai ocupați la cei care dorm. */
const FLOORS = [["game", "În partidă", "#ff6a1a"], ["lobby", "În lobby", "#c6ff1a"], ["online", "Online", "#fff"], ["offline", "Offline", "#8d8b80"]];
const FACE = { game: "shout", lobby: "happy", online: "happy", offline: "sleep" };
const TABS = [["Prieteni", "friends"], ["Cereri", "mail"], ["Recenți", "clock"]];
const DONE = { add: "Cerere trimisă.", accept: "Sunteți prieteni.", refuse: "Cerere refuzată.", cancel: "Cerere anulată.", remove: "Nu mai sunteți prieteni.", block: "Utilizator blocat.", unblock: "Utilizator deblocat." };
const CALLED = { sent: "Chemat", here: "E aici", game: "În partidă", offline: "Offline", declined: "A refuzat" };

let live = null; // { id, net }: conexiunea contului autentificat
let lists = null; // { friends, incoming, sent, blocked }
let where = {}; // prieten → { s, seen }
let recent = null, found = null, asked = ""; // recenții și ultima căutare
let tab = 0;
let knocks = []; // invitațiile primite, cea mai nouă prima
let called = {}; // cont → răspunsul camerei la invitația trimisă de aici

const stateOf = (id) => where[id]?.s ?? "offline";
function ago(at) {
  if (!at) return "Offline";
  const min = Math.floor((Date.now() - at) / 60_000);
  return min < 1 ? "acum o clipă" : min < 60 ? `acum ${many(min, "un minut", "minute")}` : min < 360 ? `acum ${many(Math.floor(min / 60), "o oră", "ore")}` : when(at, { time: false }).toLowerCase();
}
const status = (id) => (stateOf(id) === "offline" ? ago(where[id]?.seen) : FLOORS.find(([s]) => s === stateOf(id))[1]);

/** `kit`: ce au nevoie ecranele din app.js. `room()`: camera deschisă acum sau null. */
export function socialKit({ api, show, user, char: myChar, note, ask, room, inviteTo, enterRoom }) {
  // ---------- date ----------

  let loading = null;
  /** Două cereri suprapuse așteaptă același răspuns. */
  const load = () => (loading ??= api("GET", "/friends").then((data) => { lists = data; paint(); }).finally(() => { loading = null; }));
  const quietly = (p) => p.catch(() => { /* listele rămân cele vechi; ecranul Prieteni are propria reîncercare */ });

  function relationTo(id) {
    if (!lists) return undefined;
    const has = (k) => lists[k].some((p) => p.id === id);
    return has("friends") ? "friend" : has("incoming") ? "incoming" : has("sent") ? "sent" : has("blocked") ? "blocked" : null;
  }

  /** Trimite o acțiune și aduce listele la zi. Întoarce relația nouă sau undefined dacă nu a mers. */
  async function act(id, what) {
    try {
      const { relation } = await api("POST", `/people/${id}`, { act: what });
      for (const list of [recent, found]) for (const p of list ?? []) if (p.id === id) p.relation = relation;
      if (what === "block") { recent = found = null; knocks = knocks.filter((k) => k.from.id !== id); }
      quietly(load());
      note(what === "add" && relation === "friend" ? DONE.accept : DONE[what]);
      return relation;
    } catch (e) { tell(e.message); }
  }

  /** Ține o singură conexiune pentru contul autentificat; se cheamă la orice schimbare a contului. */
  function account() {
    const id = user()?.id;
    if (live?.id === id) return;
    live?.net.close();
    live = lists = recent = found = null;
    where = {}; called = {}; knocks = []; asked = ""; tab = 0;
    closeSheet();
    paint();
    if (!id) return;
    live = { id, net: connect({
      path: "/api/live", ping: 30_000, slowest: 60_000, onMessage,
      // O sesiune încheiată refuză conexiunea la nesfârșit: aflăm o dată, iar `api` ne trece pe invitat.
      onOnline: (ok) => { if (!ok) quietly(api("GET", "")); },
      onClosed: () => { /* prea multe file deschise: aici rămâne ultima prezență știută */ },
    }) };
  }

  function onMessage(msg) {
    if (msg.t === "presence") {
      where = msg.all ? msg.friends : { ...where, ...msg.friends };
      if (msg.all && (msg.changed || !lists)) quietly(load());
    } else if (msg.t === "invite") {
      knocks = [{ ...msg, until: Date.now() + msg.ms }, ...knocks.filter((k) => k.from.id !== msg.from.id && k.room.code !== msg.room.code)];
      closeSheet();
    } else if (msg.t === "uninvite") knocks = knocks.filter((k) => k.room.code !== msg.code);
    else if (msg.t === "gone") note(msg.text);
    else if (msg.t === "go") { knocks = []; enterRoom(msg.code); }
    paint();
  }

  function paint() {
    const now = screen();
    if (["home", "profile", "friends", "find", "settings"].includes(now?.name) || (room() && ["lobby", "podium"].includes(now?.name))) now.update?.();
    drawSheet();
    drawKnock();
  }

  // ---------- bucăți comune ----------

  const online = () => (lists?.friends ?? []).filter((p) => stateOf(p.id) !== "offline");
  /** Cine poate fi chemat acum: online, dar nu în partidă și nici deja aici. */
  const callable = () => online().filter((p) => stateOf(p.id) !== "game" && !room()?.users.includes(p.id));
  /** Rezumatul de pe Acasă și din profil: ce e nou, altfel cine e prin preajmă. */
  const summary = () => (!lists ? "" : lists.incoming.length ? many(lists.incoming.length, "o cerere nouă", "cereri noi") : online().length ? many(online().length, "un prieten online", "prieteni online") : "");

  const requests = () => lists?.incoming.length ?? 0;
  const face3 = (p, m = FACE[stateOf(p.id)], size = "mid") => guy3d(p.char, m, { size: m === "happy" ? "" : size });
  const SIDE = { friend: '<span class="gata">Prieteni</span>', blocked: '<span class="gata">Blocat</span>' };
  const button = (id, what, text, cls = "") => `<button class="cip ${cls}" data-act="${what}" data-id="${id}">${text}</button>`;
  const sideOf = (id, relation) => SIDE[relation] ?? (relation === "sent" ? button(id, "cancel", "Anulează") : relation === "incoming" ? button(id, "accept", "Acceptă", "l") : button(id, "add", "Adaugă", "l"));
  const row = (p, sub, side) => `<li><button class="cine" data-person="${p.id}">${guy3d(p.char)}<span><em>${esc(p.name)}</em><small>${sub}</small></span></button>${side}</li>`;
  const at = (p) => (p.username ? `@${esc(p.username)}` : "Cont ascuns");
  const lonely = (char, line, text, mood = "calm") => `<div class="incarc" role="status">${guy3d(char, mood, { size: "mid" })}<b>${line}</b>${text ? `<p>${text}</p>` : ""}</div>`;

  /** Apăsările pe care le au toate ecranele cu oameni: deschide fișa sau face acțiunea de pe rând. */
  const people = (ctx) => {
    ctx.on("click", "[data-person]", (b) => openPerson(byId(b.dataset.person)));
    ctx.on("click", "[data-act]", async (b) => { b.disabled = true; await act(b.dataset.id, b.dataset.act); b.disabled = false; screen().update?.(); });
  };
  const byId = (id) => [...Object.values(lists ?? {}).flat(), ...(recent ?? []), ...(found ?? [])].find((p) => p.id === id);
  /** Rescrie o listă doar când s-a schimbat, ca animațiile să nu o ia de la capăt la fiecare mesaj. */
  const put = (el, str) => { if (el.drawn !== str) el.innerHTML = el.drawn = str; };

  // ---------- ecrane ----------

  const screens = {
    friends(ctx) {
      const { char } = user();
      ctx.el.innerHTML = `${head("Prieteni", 'data-view="home"', `<button class="cip" data-view="find">${ICON.search}Caută</button>`)}<div class="curge"></div><nav class="file" role="tablist" aria-label="Secțiuni">${TABS.map(([name, icon], i) => `<button role="tab" data-i="${i}">${ICON[icon]}<span>${name}</span>${i === 1 ? '<span class="nr" hidden></span>' : ""}</button>`).join("")}</nav>`;
      const area = ctx.$(".curge"), nr = ctx.$(".nr"), wait = lonely(char, "Bat la uși");
      let failed = null; // mesajul ultimei cereri nereușite
      const floors = () => {
        if (!lists.friends.length) return lonely(char, "Încă nu e nimeni aici.", "Caută-ți prietenii după username sau adaugă-i din Recenți, după o partidă.", "worry");
        // Câți încap pe un rând fără să se îngusteze sub mărimea unui deget; restul trec pe rândul următor.
        const lw = Math.min(92, (app.clientWidth - 40) / 4);
        return FLOORS.map(([s, name, color]) => [s, name, color, lists.friends.filter((p) => stateOf(p.id) === s)]).filter(([, , , who]) => who.length).map(([s, name, color, who]) => `<section class="etaj" style="--k:${color}"><h2>${name}<b>${who.length}</b></h2>${Array.from({ length: Math.ceil(who.length / 4) }, (_, i) => lineup(who.slice(i * 4, i * 4 + 4).map((p) => ({
          name: p.name, color: s === "offline" ? "#55544b" : TINT[p.char], cls: s === "offline" ? "offline" : "", attr: `data-person="${p.id}" aria-label="${esc(p.name)}, ${esc(status(p.id))}"`, html: face3(p),
        })), lw, lw * 1.62)).join("")}</section>`).join("");
      };
      const mail = () => {
        const { incoming, sent } = lists;
        if (!incoming.length && !sent.length) return lonely(char, "Nicio cerere.", "Cererile primite și cele trimise de tine apar aici.");
        return `${incoming.map((p) => `<button class="banda cerere" data-person="${p.id}" style="${fieldOf(p.char)}">${guy3d(p.char, "happy", { size: "mid" })}<span class="txt"><b class="tt">${esc(p.name)}</b>vrea să fiți prieteni</span></button><div class="doua"><button data-act="accept" data-id="${p.id}">Acceptă</button><button data-act="refuse" data-id="${p.id}">Refuză</button></div>`).join("")}
          ${sent.length ? `<h2 class="tt trimise">Trimise</h2><ul class="oameni">${sent.map((p) => row(p, `${at(p)}, așteaptă`, sideOf(p.id, "sent"))).join("")}</ul>` : ""}`;
      };
      const met = () => (recent.length ? `<ul class="oameni">${recent.map((p) => row(p, `${many(p.games, "o partidă", "partide")}, ${when(p.at, { time: false }).toLowerCase()}`, sideOf(p.id, p.relation))).join("")}</ul>`
        : lonely(char, "Încă nu ai cu cine.", "Jucătorii cu cont din partidele tale încheiate apar aici."));
      const update = () => {
        if (!user()) return;
        const some = tab === 2 ? recent : lists, n = requests();
        put(area, some ? [floors, mail, met][tab]() : failed ? `<div class="incarc" role="status">${guy3d(char, "worry", { size: "mid" })}<b>${esc(failed)}</b><button class="cip retry">Încearcă din nou</button></div>` : wait);
        ctx.$$("[data-i]").forEach((b, i) => b.setAttribute("aria-selected", i === tab));
        nr.hidden = !n;
        nr.textContent = n;
      };
      const fetchAll = () => {
        const wrong = (e) => { failed = e.message; if (ctx.el.isConnected) update(); };
        failed = null;
        load().catch(wrong);
        api("GET", "/recent").then((data) => { recent = data.people; if (ctx.el.isConnected) update(); }, wrong);
      };
      people(ctx);
      ctx.on("click", ".retry", () => { fetchAll(); update(); });
      ctx.on("click", "[data-i]", (b) => { tab = Number(b.dataset.i); area.scrollTop = 0; update(); });
      update();
      fetchAll();
      return update;
    },

    find(ctx) {
      const { char } = user();
      ctx.el.innerHTML = `${head("Caută", 'data-view="friends"')}<form class="cauta pe-alb"><label for="who">@</label><input id="who" value="${esc(asked)}" placeholder="username" maxlength="20" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" aria-label="Username-ul prietenului" /></form><div class="curge" role="status"></div>`;
      const input = ctx.$("input"), hits = ctx.$(".curge");
      let timer, text = asked;
      const update = () => {
        put(hits, text.length < 3 ? '<p class="gol">Scrie primele litere din username, cel puțin trei.</p>' : !found || asked !== text ? '<p class="gol">Caut</p>'
          : found.length ? `<ul class="oameni">${found.map((p) => row(p, at(p), sideOf(p.id, p.relation))).join("")}</ul>` : lonely(char, `Nu găsesc pe nimeni cu „${esc(text)}”.`, "", "worry"));
      };
      const seek = async () => {
        const mine = text;
        if (mine.length < 3) return;
        try {
          const { people: list } = await api("GET", `/search?q=${encodeURIComponent(mine)}`);
          if (mine !== text) return;
          found = list;
          asked = mine;
          update();
        } catch (e) { if (ctx.el.isConnected && mine === text) put(hits, lonely(char, esc(e.message), "", "worry")); }
      };
      ctx.on("input", "input", () => {
        text = input.value.trim().replace(/^@/, "");
        clearTimeout(timer);
        timer = ctx.after(350, seek);
        update();
      });
      ctx.on("submit", "form", (_, e) => { e.preventDefault(); input.blur(); clearTimeout(timer); seek(); });
      people(ctx);
      update();
      if (!asked) ctx.after(calm ? 0 : 300, () => input.focus({ preventScroll: true }));
      return update;
    },

    /** Invitatul are aici doar intrarea în cont și despre joc. */
    settings(ctx) {
      const PREFS = { invisible: ["Mod invizibil", "Prietenii te văd deconectat"], visible: ["Profil vizibil", "Oprit, îl văd doar prietenii"], searchable: ["Pot fi găsit", "Căutare după username"] };
      const char = myChar(), account = user(), about = `<li><button class="about">Despre joc${ICON.next}</button></li>`;
      ctx.el.classList.add("setari-e");
      ctx.el.innerHTML = `<div class="scena" style="${fieldOf(char)}">${head("Setări", 'data-view="home"')}<b class="stare tt"></b><button class="atinge" data-tap aria-label="Salută personajul">${guy3d(char, "happy", { size: "big", look: [-0.5, 0.4] })}</button></div><div class="curge"><ul class="comuta">${account ? `${account.admin ? `<li><button data-view="admin"><span>Administrare<small>Propuneri, dicționar, conturi</small></span>${ICON.star}</button></li>` : ""}${Object.entries(PREFS).map(([k, [name, text]]) => `<li><button role="switch" data-k="${k}"><span>${name}<small>${text}</small></span><i class="sw"></i></button></li>`).join("")}
        <li><button data-view="password">Schimbă parola${ICON.next}</button></li><li><button class="barred" aria-expanded="false"><span>Conturi blocate</span>${ICON.next}</button><ul class="oameni" hidden></ul></li>${about}<li><button class="iesi">Ieși din cont${ICON.exit}</button></li>`
        : `<li><button data-view="login"><span>Intră în cont<small>Cu username și parolă</small></span>${ICON.next}</button></li><li><button data-view="signup"><span>Creează cont<small>Statistici, istoric și prieteni</small></span>${ICON.plus}</button></li><li><button data-view="name"><span>Numele și personajul<small>Rămân pe acest telefon</small></span>${ICON.next}</button></li>${about}`}</ul></div>`;
      const mark = ctx.$(".stare"), g = ctx.$(".scena .g"), barred = ctx.$(".oameni");
      const update = () => {
        if (!account) { mark.textContent = "Joci fără cont"; return; }
        if (!user()) return;
        const { privacy } = user(), blocked = lists?.blocked ?? [];
        ctx.$$("[role=switch]").forEach((b) => b.setAttribute("aria-checked", privacy[b.dataset.k]));
        g.classList.toggle("ascuns", privacy.invisible);
        mark.textContent = privacy.invisible ? "Joci pe ascuns" : "Prietenii te văd";
        ctx.$(".barred span").textContent = `Conturi blocate${lists ? `: ${blocked.length}` : ""}`;
        put(barred, blocked.map((p) => row(p, at(p), button(p.id, "unblock", "Deblochează"))).join("") || '<li class="gol">Nu ai blocat pe nimeni.</li>');
      };
      people(ctx);
      ctx.on("click", ".barred", (b) => { barred.hidden = !barred.hidden; b.setAttribute("aria-expanded", !barred.hidden); });
      ctx.on("click", "[role=switch]", async (b) => {
        const on = !user().privacy[b.dataset.k];
        b.setAttribute("aria-checked", on);
        try { await api("PATCH", "", { privacy: { [b.dataset.k]: on } }); } catch (e) { note(e.message); }
        if (!user()) return;
        update();
        if (b.dataset.k === "invisible" && !user().privacy.invisible) tap(g);
      });
      ctx.on("click", ".iesi", () => ask("Ieși din cont?", "Ies", async () => {
        try {
          await api("POST", "/logout", {});
          show("welcome");
          note("Ai ieșit din cont.");
        } catch (e) { note(e.message); }
      }));
      update();
      return update;
    },
  };

  // ---------- fișa unui jucător și lista de chemat, peste orice ecran ----------

  const sheet = $("#sheet");
  sheet.addEventListener("close", () => drawKnock());
  sheet.addEventListener("click", async (e) => {
    const go = e.target.closest("[data-act]"), call = e.target.closest("[data-call]");
    if (call) { tap($(".g", call)); return callFriend(call.dataset.call); }
    if (!go) return;
    const { act: what, id } = go.dataset, run = async () => {
      go.disabled = true;
      const relation = await act(id, what);
      go.disabled = false;
      if (relation !== undefined) refreshPerson(id);
    };
    if (what === "block") ask("Îl blochezi? Nu te mai găsește și nu îți mai vede profilul.", "Blochez", run);
    else if (what === "remove") ask("Îl elimini dintre prieteni?", "Elimin", run);
    else run();
  });

  let person = null; // ce se știe deja: { id, name, char }, apoi și profilul de la server
  /** `known`: numele și personajul de pe ecran, valabile și când profilul e ascuns. */
  function openPerson(known) {
    if (!known || known.id === user()?.id) return;
    person = { known, data: null };
    openSheet(drawPerson, known.name, "foaie");
    refreshPerson(known.id);
  }
  async function refreshPerson(id) {
    if (person?.known.id !== id) return;
    let data;
    try { data = await api("GET", `/people/${id}`); } catch (e) { data = { error: e.message }; }
    if (person?.known.id !== id) return;
    person.data = data;
    drawSheet();
  }
  function drawPerson() {
    const { known, data } = person, { id } = known, char = data?.char ?? known.char, relation = relationTo(id) ?? data?.relation ?? null, s = data?.stats, here = relation === "friend";
    const does = (what, text, cls = "") => `<button class="${cls}" data-act="${what}" data-id="${id}">${label(text)}</button>`;
    const main = !data ? "" : here ? (room() && ["online", "lobby"].includes(stateOf(id)) && !room().users.includes(id) ? `<button data-call="${id}">${label(CALLED[called[id]] ?? "Cheamă-l aici")}</button>` : "") + does("remove", "Elimină", "alb")
      : relation === "incoming" ? does("accept", "Acceptă") + does("refuse", "Refuză", "alb")
      : relation === "sent" ? does("cancel", "Anulează cererea", "alb") : relation === "blocked" ? does("unblock", "Deblochează", "alb") : does("add", "Adaugă prieten");
    const inside = !data ? "Deschid profilul" : data.error ? esc(data.error) : relation === "blocked" ? "Cont blocat. Nu te găsește și nu îți vede profilul." : data.closed ? "Profil privat. Îl văd doar prietenii." : !s.games ? "Nicio partidă încheiată încă." : "";
    const mood = data?.closed ? "hide" : here ? FACE[stateOf(id)] : "happy";
    return `<div class="om alb" style="${fieldOf(char)}">${data && !data.error && relation !== "blocked" ? `<button class="bloc" data-act="block" data-id="${id}">Blochează</button>` : ""}${X}<h2 class="tt">${esc(data?.name ?? known.name)}</h2><p>${data?.username ? `@${esc(data.username)}<br>` : ""}${here ? status(id) : ""}</p>${guy3d(char, mood, { size: "mid", look: [-0.5, 0] })}</div>
      ${inside ? `<p class="gol">${inside}</p>` : `<div class="fapte">${factsOf(s)}</div>`}<p class="nota hint" role="status"></p>${main ? `<div class="bara">${main}</div>` : ""}`;
  }

  function callFriend(id) {
    if (user().privacy.invisible) return tell("Ești invizibil. Oprește modul din Setări ca să chemi prieteni.");
    if (called[id] === "sent" || called[id] === "here") return;
    called[id] = "sent";
    drawSheet();
    if (!inviteTo(id)) { delete called[id]; drawSheet(); }
  }
  /** Anunțurile stau sub fereastra modală, deci aici mesajul se scrie chiar în ea. */
  function tell(text) { const hint = sheetOpen() && $(".hint", sheet); if (hint) hint.textContent = text; else note(text); }
  /** Răspunsul camerei la o invitație trimisă de pe acest telefon. */
  function invited({ user: id, state }) {
    const name = byId(id)?.name ?? "Prietenul tău";
    if (state === "hidden" || state === "full") { delete called[id]; paint(); return tell(state === "full" ? "Camera e plină." : "Ești invizibil. Oprește modul din Setări ca să chemi prieteni."); }
    called[id] = state;
    // Invitația expiră după un minut; atunci poate fi chemat din nou.
    setTimeout(() => { if (called[id] === state) { delete called[id]; paint(); } }, state === "sent" ? 60_000 : 8000);
    if (state === "declined") note(`${name} nu poate acum.`);
    paint();
  }
  function openCall() {
    called = Object.fromEntries(Object.entries(called).filter(([, s]) => s === "sent"));
    openSheet(() => {
      const here = room()?.users ?? [], near = online().filter((p) => !here.includes(p.id));
      return `${sheetHead("Cheamă prieteni")}<div class="curge aproape">${near.map((p) => { const c = called[p.id], busy = stateOf(p.id) === "game"; return `<button class="${c === "sent" ? "chemat" : ""}" data-call="${p.id}" ${busy ? "disabled" : ""}>${face3(p, c === "declined" ? "worry" : busy ? "shout" : "happy")}<span>${esc(p.name)}</span><small>${CALLED[c] ?? (busy ? "În partidă" : "Cheamă")}</small></button>`; }).join("")}</div><p class="nota hint" role="status">${near.length ? "Invitația le apare direct în joc și ține un minut." : lists?.friends.length ? "Niciun prieten online acum. Trimite-le linkul camerei." : "Încă nu ai prieteni în listă. Trimite linkul camerei."}</p>`;
    }, "Cheamă prieteni", "foaie");
  }

  // ---------- invitația primită ----------

  const knock = $("#knock");
  let clock;
  function drawKnock() {
    knocks = knocks.filter((k) => k.until > Date.now() && k.room.code !== room()?.code);
    const k = room()?.playing || sheet.open ? null : knocks[0];
    clearTimeout(clock);
    if (k) clock = setTimeout(drawKnock, k.until - Date.now() + 50);
    knock.classList.toggle("on", Boolean(k));
    knock.inert = !k;
    if (!k || knock.shown === k) return;
    knock.shown = k;
    const { from, room: { code, players, max, mode, settings: s, party } } = k, left = k.until - Date.now();
    knock.innerHTML = `<div class="banda">${guy3d(from.char, "waveA", { size: "mid" })}<span class="txt"><b class="tt">${esc(from.name)}</b>te cheamă ${party ? "la un turneu Party" : GAMES[mode] ? `la ${GAMES[mode].name}` : "în cameră, fără joc ales"}<br>${players} din ${max} înăuntru${s?.rounds != null ? `, ${s.rounds ? many(s.rounds, "o rundă", "runde") : "runde nelimitate"}` : ""}</span><i class="fitil"></i></div><div class="bara"><button data-k="accept">${label("Acceptă")}</button><button class="alb" data-k="decline">${label("Refuză")}</button></div>`;
    react($(".g", knock), 0, left);
    if (!calm) $(".fitil", knock).animate([["100%", "0px"], ["0%", "var(--d)"]].map(([x, y]) => ({ clipPath: `polygon(0 var(--d),${x} ${y},${x} 100%,0 100%)` })), { duration: left, fill: "forwards" });
    knock.code = code;
  }
  knock.addEventListener("click", (e) => {
    const t = e.target.closest("[data-k]")?.dataset.k, { code } = knock;
    if (!t) return;
    knocks = knocks.filter((k) => k.room.code !== code);
    if (!live?.net.send({ t, code }) && t === "accept") note("Nu ești conectat. Încearcă din nou imediat.");
    drawKnock();
  });

  return { screens, account, paint, summary, requests, online, callable, friends: () => lists?.friends ?? [], relationTo, act, openPerson, openCall, invited, drawKnock, leftRoom() { called = {}; } };
}
