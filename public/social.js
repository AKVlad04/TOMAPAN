// Prietenii pe telefon: legătura vie cu prezența, ecranele lor, fișa unui jucător și invitațiile primite.
import { ICON, TINT, guy } from "./art.js";
import { $, $$, app, calm, esc, fitText, html, screen } from "./ui.js";
import { connect } from "./net.js";
import { pose } from "./react.js";
import { many, noun, num, percent, when } from "./stats.js";

/** Etajele blocului, de la cei mai ocupați la cei care dorm. */
const FLOORS = [["game", "În partidă"], ["lobby", "În lobby"], ["online", "Online"], ["offline", "Offline"]];
const FACE = { game: "shout", lobby: "happy", online: "calm", offline: "sleep" };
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
export function socialKit({ api, show, user, top, greet, pager, note, ask, room, inviteTo, enterRoom }) {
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
    if (!sheet.hidden) closeSheet();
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
      if (!sheet.hidden) closeSheet();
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

  const pal = (p, side = "") => `<button class="pal is-${stateOf(p.id)}" data-person="${p.id}" style="--i:${p.char}">${stateOf(p.id) === "offline" ? pose(p.char, 6) : guy(p.char, FACE[stateOf(p.id)])}<span>${esc(p.name)}</span><small>${side || esc(status(p.id))}</small></button>`;
  const SIDE = { friend: "<i>Prieteni</i>", blocked: "<i>Blocat</i>" };
  const button = (id, what, text, cls = "") => `<button class="do ${cls}" data-act="${what}" data-id="${id}">${text}</button>`;
  const sideOf = (id, relation) => SIDE[relation] ?? (relation === "sent" ? button(id, "cancel", "Anulează", "dim") : relation === "incoming" ? button(id, "accept", "Acceptă") : button(id, "add", "Adaugă"));
  const row = (p, sub, side, face = "happy") => `<li><button class="who" data-person="${p.id}">${guy(p.char, face)}<span class="t"><em>${esc(p.name)}</em><small>${sub}</small></span></button>${side}</li>`;
  const at = (p) => (p.username ? `@${esc(p.username)}` : "Cont ascuns");
  const lonely = (char, line, text, face = "calm") => `<div class="void"><p class="say">${line}</p><div class="stage">${guy(char, face)}</div><p class="hush">${text}</p></div>`;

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
      ctx.el.innerHTML = `${top("Prieteni", 'data-view="profile"', `<button class="chip seek" data-view="find">${ICON.search}Caută</button>`)}<div class="view"><div class="track">${TABS.map(() => '<section class="scroll"></section>').join("")}</div></div><nav class="tabs" aria-label="Secțiuni">${TABS.map(([name, icon], i) => `<button data-i="${i}">${ICON[icon]}<span>${name}</span></button>`).join("")}</nav>`;
      const pages = ctx.$$("section"), wait = `<div class="load" role="status">${guy(char, "calm")}<p>Bat la uși</p></div>`;
      const block = () => {
        if (!lists.friends.length) return lonely(char, "Blocul e gol.", "Caută-ți prietenii după username sau adaugă-i din Recenți, după o partidă.", "worry");
        return FLOORS.map(([s, name]) => [s, name, lists.friends.filter((p) => stateOf(p.id) === s)]).filter(([, , who]) => who.length)
          .map(([s, name, who]) => `<section class="floor ${s}"><h2>${name}<b>${who.length}</b></h2><div>${who.map((p) => pal(p, s === "offline" ? "" : `@${esc(p.username)}`)).join("")}</div></section>`).join("");
      };
      const requests = () => {
        const { incoming, sent } = lists;
        if (!incoming.length && !sent.length) return lonely(char, "Nu bate nimeni.", "Cererile primite și cele trimise de tine apar aici.");
        return `${incoming.map((p) => `<div class="door2" style="--t:${TINT[p.char]}"><button class="who" data-person="${p.id}">${guy(p.char, "happy")}<span><b>${esc(p.name)}</b><small>${at(p)}</small><em>vrea să fiți prieteni</em></span></button><div>${button(p.id, "accept", "Acceptă")}${button(p.id, "refuse", "Refuză", "no")}</div></div>`).join("")}
          ${sent.length ? `<h2>Trimise</h2><ul class="folk">${sent.map((p) => row(p, `${at(p)}, așteaptă răspuns`, sideOf(p.id, "sent"), "calm")).join("")}</ul>` : ""}`;
      };
      const met = () => (recent.length ? `<ul class="folk">${recent.map((p) => row(p, `${many(p.games, "o partidă", "partide")}, ${when(p.at, { time: false }).toLowerCase()}`, sideOf(p.id, p.relation))).join("")}</ul>`
        : lonely(char, "Încă nu ai cu cine.", "Jucătorii cu cont din partidele tale încheiate apar aici."));
      const failed = (e) => `<div class="load" role="status">${guy(char, "worry")}<p>${esc(e.message)}</p><button class="chip retry">Încearcă din nou</button></div>`;
      const update = () => {
        if (!user()) return;
        put(pages[0], lists ? block() : wait);
        put(pages[1], lists ? requests() : wait);
        put(pages[2], recent ? met() : wait);
        const n = lists?.incoming.length ?? 0, mail = ctx.$('[data-i="1"]');
        mail.dataset.n = n || "";
        mail.setAttribute("aria-label", n ? `Cereri, ${many(n, "una nouă", "noi")}` : "Cereri");
      };
      const fetchAll = () => {
        load().catch((e) => { if (!lists && ctx.el.isConnected) [0, 1].forEach((i) => put(pages[i], failed(e))); });
        api("GET", "/recent").then((data) => { recent = data.people; if (ctx.el.isConnected) update(); }, (e) => { if (!recent && ctx.el.isConnected) put(pages[2], failed(e)); });
      };
      people(ctx);
      ctx.on("click", ".retry", () => { pages.forEach((p) => { p.drawn = ""; }); update(); fetchAll(); });
      pager(ctx, tab, (i) => { tab = i; });
      update();
      fetchAll();
      return update;
    },

    find(ctx) {
      const { char } = user();
      ctx.el.innerHTML = `${top("Caută", 'data-view="friends"')}<form class="look"><label for="who">@</label><input id="who" value="${esc(asked)}" placeholder="username" maxlength="20" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" aria-label="Username-ul prietenului" /></form><div class="scroll hits" role="status"></div>`;
      const input = ctx.$("input"), hits = ctx.$(".hits");
      let timer, text = asked;
      const say = (line, face) => `<div class="load">${guy(char, face)}<p>${line}</p></div>`;
      const update = () => {
        const some = text.length >= 3;
        put(hits, !some ? say("Scrie primele litere din username, cel puțin trei.", "calm") : !found || asked !== text ? say("Caut", "calm")
          : found.length ? `<ul class="folk">${found.map((p) => row(p, at(p), sideOf(p.id, p.relation))).join("")}</ul>` : say(`Nu găsesc pe nimeni cu „${esc(text)}”.`, "worry"));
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
        } catch (e) { if (ctx.el.isConnected && mine === text) put(hits, say(esc(e.message), "worry")); }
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
      if (!asked) input.focus({ preventScroll: true });
      return update;
    },

    settings(ctx) {
      const PREFS = { invisible: ["Mod invizibil", "Prietenii te văd deconectat"], visible: ["Profil vizibil", "Oprit, îl văd doar prietenii"], searchable: ["Pot fi găsit", "Căutare după username"] };
      ctx.el.innerHTML = `${top("Setări", 'data-view="profile"')}<div class="scroll"><button class="veil" type="button" style="--t:${TINT[user().char]}" aria-label="Salută personajul">${guy(user().char, "happy")}<span></span></button>
        <div class="prefs">${Object.entries(PREFS).map(([k, [name, text]]) => `<button role="switch" data-k="${k}"><span>${name}<small>${text}</small></span><i></i></button>`).join("")}<button data-view="password">Schimbă parola${ICON.next}</button><button class="barred" aria-expanded="false"><span>Conturi blocate</span>${ICON.next}</button><ul class="folk" hidden></ul><button class="out">Ieși din cont${ICON.exit}</button></div></div>`;
      const veil = ctx.$(".veil"), barred = ctx.$(".folk");
      const update = () => {
        if (!user()) return;
        ctx.$$("[role=switch]").forEach((b) => b.setAttribute("aria-checked", user().privacy[b.dataset.k]));
        veil.classList.toggle("gone", user().privacy.invisible);
        $("span", veil).textContent = user().privacy.invisible ? "Joci pe ascuns" : "Prietenii te văd";
        const blocked = lists?.blocked ?? [];
        ctx.$(".barred span").textContent = `Conturi blocate${lists ? `: ${blocked.length}` : ""}`;
        put(barred, blocked.map((p) => row(p, at(p), button(p.id, "unblock", "Deblochează", "dim"), "calm")).join("") || "<li class=\"none\">Nu ai blocat pe nimeni.</li>");
      };
      people(ctx);
      ctx.on("click", ".veil", () => greet(ctx, veil, user().char, "happy"));
      ctx.on("click", ".barred", (b) => { barred.hidden = !barred.hidden; b.setAttribute("aria-expanded", !barred.hidden); });
      ctx.on("click", "[role=switch]", async (b) => {
        const on = !user().privacy[b.dataset.k];
        b.setAttribute("aria-checked", on);
        try { await api("PATCH", "", { privacy: { [b.dataset.k]: on } }); } catch (e) { note(e.message); }
        update();
      });
      ctx.on("click", ".out", () => ask("Ieși din cont?", "Ies", async () => {
        try {
          await api("POST", "/logout", {});
          show("home");
          note("Ai ieșit din cont. Poți juca și ca invitat.");
        } catch (e) { note(e.message); }
      }));
      update();
      return update;
    },
  };

  // ---------- fișa unui jucător și lista de chemat, peste orice ecran ----------

  const sheet = $("#sheet");
  let content = null; // funcția care scrie conținutul
  sheet.hidden = true;
  const closeSheet = () => sheet.close();
  function openSheet(draw, label) {
    content = draw;
    sheet.drawn = null;
    sheet.setAttribute("aria-label", label);
    sheet.hidden = false;
    drawSheet();
    if (!sheet.open) { sheet.showModal(); sheet.focus(); }
  }
  function drawSheet() { if (!sheet.hidden) put(sheet, content()); }
  sheet.addEventListener("close", () => { sheet.hidden = true; content = null; drawKnock(); });
  sheet.addEventListener("click", async (e) => {
    if (e.target === sheet || e.target.closest(".close")) return closeSheet();
    const go = e.target.closest("[data-act]"), call = e.target.closest("[data-call]"), who = e.target.closest("[data-person]");
    if (call) return callFriend(call.dataset.call);
    if (who) return openPerson(byId(who.dataset.person));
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
    openSheet(drawPerson, known.name);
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
    const main = !data ? "" : relation === "friend" ? (room() && ["online", "lobby"].includes(stateOf(id)) && !room().users.includes(id) ? `<button data-call="${id}">${CALLED[called[id]] ?? "Cheamă-l aici"}</button>` : "") + `<button class="dim" data-act="remove" data-id="${id}">Elimină</button>`
      : relation === "incoming" ? `<button data-act="accept" data-id="${id}">Acceptă</button><button class="dim" data-act="refuse" data-id="${id}">Refuză</button>`
      : relation === "sent" ? `<button class="dim" data-act="cancel" data-id="${id}">Anulează cererea</button>`
      : relation === "blocked" ? `<button class="dim" data-act="unblock" data-id="${id}">Deblochează</button>` : `<button data-act="add" data-id="${id}">Adaugă prieten</button>`;
    const inside = !data ? '<p class="quiet">Deschid profilul</p>' : data.error ? `<p class="quiet">${esc(data.error)}</p>`
      : relation === "blocked" ? '<p class="quiet">Cont blocat. Nu te găsește și nu îți vede profilul.</p>'
      : data.closed ? '<p class="quiet">Profil privat. Îl văd doar prietenii.</p>'
      : !s.games ? '<p class="quiet">Nicio partidă încheiată încă.</p>'
      : `<div class="feats"><p class="wide"><b>${s.wins}</b><span>${noun(s.wins, "victorie", "victorii")} din ${many(s.games, "o partidă", "partide")}</span><i>${percent(s.winRate)}</i></p>
        ${[[num(s.average, 0), "puncte pe partidă"], [s.record ?? "–", "record"], [s.bestRound ?? "–", "cea mai bună rundă"], [s.bestLetter ?? "–", "litera preferată"]].map(([n, text]) => `<p><b>${n}</b><span>${text}</span></p>`).join("")}</div>`;
    return `<div class="person" style="--t:${TINT[char]}"><header><button class="close" aria-label="Închide">${ICON.close}</button>${data && !data.error && relation !== "blocked" ? `<button class="bar0" data-act="block" data-id="${id}">Blochează</button>` : ""}</header>
      <div class="bust">${data?.closed ? guy(char, "shy") : here && stateOf(id) === "offline" ? pose(char, 6) : guy(char, here ? FACE[stateOf(id)] : "happy")}<div><h2>${esc(data?.name ?? known.name)}</h2>${here ? `<em class="is-${stateOf(id)}">${status(id)}</em>` : ""}</div></div>
      ${data?.username ? `<p class="tagline"><b>@${esc(data.username)}</b><span>din ${new Date(data.createdAt).toLocaleDateString("ro", { day: "numeric", month: "long", year: "numeric" })}</span></p>` : ""}${inside}<p class="hint" role="status"></p><div class="deeds">${main}</div></div>`;
  }

  function callFriend(id) {
    if (user().privacy.invisible) return tell("Ești invizibil. Oprește modul din Setări ca să chemi prieteni.");
    if (called[id] === "sent" || called[id] === "here") return;
    called[id] = "sent";
    drawSheet();
    if (!inviteTo(id)) { delete called[id]; drawSheet(); }
  }
  /** Anunțurile stau sub fereastra modală, deci aici mesajul se scrie chiar în ea. */
  function tell(text) { if (sheet.hidden) note(text); else $(".hint", sheet).textContent = text; }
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
      return `<div class="person callers"><header><h2>Cheamă prieteni</h2><button class="close" aria-label="Închide">${ICON.close}</button></header>
        <div class="near">${near.map((p) => { const c = called[p.id], busy = stateOf(p.id) === "game"; return `<button class="pal is-${stateOf(p.id)}${c === "sent" ? " rung" : ""}" data-call="${p.id}" ${busy ? "disabled" : ""}>${guy(p.char, c === "declined" ? "worry" : c ? "win" : FACE[stateOf(p.id)])}<span>${esc(p.name)}</span><small>${CALLED[c] ?? (busy ? "În partidă" : "Cheamă")}</small></button>`; }).join("") || `<p class="quiet">${lists?.friends.length ? "Niciun prieten online acum. Trimite-le linkul camerei." : "Încă nu ai prieteni în listă. Trimite linkul camerei."}</p>`}</div><p class="hint" role="status">${near.length ? "Invitația le apare direct în joc și ține un minut." : ""}</p></div>`;
    }, "Cheamă prieteni");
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
    const { from, room: { code, players, max, settings: s } } = k;
    knock.innerHTML = `<div class="who2">${guy(from.char, "shout")}</div><div class="what"><h2>${esc(from.name)}</h2><p>te cheamă la joc</p><small>${players} din ${max} în cameră<br>${s.rounds ? many(s.rounds, "o rundă", "runde") : "runde nelimitate"}${s.seconds ? `, ${s.seconds}&nbsp;s` : ""}</small></div><div class="fuse"><i></i></div><div class="bar split"><button data-k="accept">Acceptă</button><button data-k="decline">Refuză</button></div>`;
    if (!calm) $(".fuse i", knock).animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: k.until - Date.now(), fill: "forwards" });
    fitText($("h2", knock), 34, 20, () => $(".what", knock).clientWidth);
    knock.code = code;
  }
  knock.addEventListener("click", (e) => {
    const t = e.target.closest("[data-k]")?.dataset.k, { code } = knock;
    if (!t) return;
    knocks = knocks.filter((k) => k.room.code !== code);
    if (!live?.net.send({ t, code }) && t === "accept") note("Nu ești conectat. Încearcă din nou imediat.");
    drawKnock();
  });

  return { screens, account, paint, summary, online, callable, relationTo, act, openPerson, openCall, invited, drawKnock, leftRoom() { called = {}; if (!sheet.hidden) closeSheet(); }, closeSheet() { if (!sheet.hidden) closeSheet(); } };
}
