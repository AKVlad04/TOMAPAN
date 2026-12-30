// Statisticile și istoricul contului: patru pagini într-un ecran, plus partida deschisă rundă cu rundă.
import { BOLT, CROWN, ICON, TINT, guy } from "./art.js";
import { $, $$, calm, clamp, count, esc, fitText, html } from "./ui.js";
import { LIBRARY } from "./shared/categories.js";
import { CATEGORIES, ENOUGH, LETTERS } from "./shared/rules.js";
import { GAMES } from "./shared/games.js";

const TABS = [["Carieră", "crown"], ["Performanță", "abc"], ["Stil", "bolt"], ["Istoric", "clock"]];
const SHOWN = 30; // câte partide încap în grafic, cât să rămână ușor de atins
const modeOf = (g) => GAMES[g.mode]?.name ?? esc(g.mode);

let stats = null, list = null; // ce s-a citit deja; se uită la revenirea în profil
let tab = 0, letter = null, scrolled = 0, opened = null, openedRound = 0;
export function forget() { stats = list = letter = null; tab = scrolled = 0; }

export const num = (n, digits = 1) => n.toLocaleString("ro", { maximumFractionDigits: digits, useGrouping: false });
export const percent = (k) => (k == null ? "–" : `${Math.round(k * 100)}%`);
/** „o rundă”, „5 runde”, „20 de runde” */
export const many = (n, one, more) => (n === 1 ? one : `${n} ${n === 0 || (n % 100 > 0 && n % 100 < 20) ? "" : "de "}${more}`);
/** Doar cuvântul, când numărul stă separat, mare: „20” + „de runde”. */
export const noun = (n, one, more) => (n === 1 ? one : many(n, one, more).slice(`${n} `.length));
/** Cele patru cifre din profil și din fișa unui prieten; `s` null cât se încarcă. */
export const factsOf = (s) => [[s ? s.wins : "–", s ? `${noun(s.wins, "victorie", "victorii")} din ${s.games}` : "victorii"], [s?.games ? num(s.average, 0) : "–", "pe partidă"], [s?.record ?? "–", "record"], [s?.bestLetter ?? "–", "litera bună"]].map(([n, text]) => `<p><b class="tt">${n}</b><span>${text}</span></p>`).join("");
const rounds = (n) => many(n, "o rundă", "runde");
const seconds = (ms) => (ms == null ? "–" : `${num(ms / 1000)} s`);
const labelOf = (id) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
export function when(at, { long, time = true } = {}) {
  const d = new Date(at), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), ago = Math.round((day(new Date()) - day(d)) / 864e5);
  const date = ago === 0 ? "Azi" : ago === 1 ? "Ieri" : d.toLocaleDateString("ro", { day: "numeric", month: long ? "long" : "short", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
  return !time ? date : `${date}, ${d.toLocaleTimeString("ro", { hour: "2-digit", minute: "2-digit" })}`;
}
const place = (g) => (g.outcome == null ? "Fără clasare" : g.outcome === "draw" ? "La egalitate pe locul 1" : `Locul ${g.rank}`);
const FACE = { win: "win", draw: "calm", loss: "worry" };

// ---------- carieră ----------

function reaction({ games, record, streak, winRate }) {
  const last = games.at(-1);
  if (streak > 1) return [`${many(streak, "", "victorii")} la rând. Nu te opri!`, "win"];
  if (games.length > 1 && record === last) return ["Ultima partidă a fost recordul tău!", "win"];
  if (last.outcome === "win") return ["Ai câștigat ultima partidă. Încă una?", "happy"];
  if (last.outcome === "draw") return ["Ultima s-a terminat la egalitate.", "calm"];
  return winRate >= 0.5 ? ["Ultima ne-a scăpat. Vreau revanșa!", "shout"] : ["Data viitoare le arătăm noi.", "worry"];
}

function career(s, char) {
  const [line, face] = reaction(s), pips = Math.max(s.bestStreak, 1);
  const parts = [["win", s.wins, "o victorie", "victorii"], ["draw", s.draws, "o egalitate", "egalități"], ["loss", s.losses, "o înfrângere", "înfrângeri"]];
  return `<p class="say">${line}</p>
    <div class="triumph" style="--t:${TINT[char]}"><p><b class="n" data-to="${s.wins}">${s.wins}</b><span>${s.wins === 1 ? "victorie" : "victorii"} din ${many(s.games.length, "o partidă", "partide")}</span></p><button class="buddy" type="button" aria-label="Salută personajul">${guy(char, face)}</button></div>
    <div class="split3" aria-hidden="true">${parts.map(([k, n]) => (n ? `<i class="${k}" style="flex-grow:${n}">${n}</i>` : "")).join("")}</div>
    <p class="legend">${parts.map(([k, n, one, more]) => `<span class="${k}">${n ? `<span class="sr">${many(n, one, more)}</span><span aria-hidden="true">${n === 1 ? one.slice(2) : more}</span>` : `0 ${more}`}</span>`).join("")}<b>${percent(s.winRate)} câștigate</b></p>
    <div class="streak"><h2>${s.streak ? `${many(s.streak, "O victorie", "victorii")} la rând` : "Nicio serie în curs"}</h2><div aria-hidden="true">${Array.from({ length: Math.min(pips, 20) }, (_, i) => `<i class="${i < s.streak ? "on" : ""}" style="--i:${i}"></i>`).join("")}</div><p>${s.bestStreak ? `Recordul tău: ${many(s.bestStreak, "o victorie", "victorii consecutive")}` : "Prima victorie pornește seria"}</p></div>
    <div class="climb"></div>
    <div class="means"><p><b>${num(s.average)}</b><span>puncte pe partidă, în medie</span></p><p><b>${num(s.perRound)}</b><span>puncte pe rundă, în medie</span></p></div>
    <button class="record" data-game="${s.record.id}">${CROWN}<b class="n" data-to="${s.record.score}">${s.record.score}</b><span>Recordul tău<small>${rounds(s.record.rounds)}, ${when(s.record.at)}</small></span>${ICON.next}</button>
    <button class="record lap" data-game="${s.bestRound.id}" data-round="${s.bestRound.n}"><i>${s.bestRound.letter}</i><b class="n" data-to="${s.bestRound.score}">${s.bestRound.score}</b><span>Cea mai bună rundă<small>din maximum ${CATEGORIES.length * 20}, ${when(s.bestRound.at, { time: false }).toLowerCase()}</small></span>${ICON.next}</button>
    <div class="solo"><i>+20</i><b class="n" data-to="${s.solo}">${s.solo}</b><span>${noun(s.solo, "răspuns corect", "răspunsuri corecte")} când nimeni altcineva n-a avut unul</span></div>`;
}

/** Scorurile ca un șir de trepte pe care se plimbă personajul. Se trage cu degetul sau cu săgețile. */
function climb(box, games, char) {
  const shown = games.slice(-SHOWN);
  let at = shown.length - 1, total = false;
  const value = (g) => (total ? g.score : g.score / g.rounds);
  box.innerHTML = `<div class="ch"><h2>Scorurile tale</h2><div role="group" aria-label="Ce arată graficul"><button data-total="">Pe rundă</button><button data-total="1">Total</button></div></div>
    <div class="read"><b></b><span></span><button class="chip" aria-label="Vezi partida">Vezi</button></div>
    <div class="steps" role="slider" tabindex="0" aria-label="Partida" aria-valuemin="1" aria-valuemax="${shown.length}">${shown.map((g) => `<i class="${g.outcome}"></i>`).join("")}<hr><div class="walker">${guy(char)}</div></div>
    <p class="legend"><span class="win">câștigată</span><span class="draw">egalitate</span><span class="loss">pierdută</span><b class="dash"></b></p>`;
  const plot = $(".steps", box), bars = $$("i", plot), walker = $(".walker", box);
  const move = (i) => {
    at = clamp(i, 0, shown.length - 1);
    const g = shown[at], v = value(g);
    bars.forEach((b, k) => b.classList.toggle("on", k === at));
    walker.style.setProperty("--x", (at + 0.5) / shown.length);
    walker.style.setProperty("--y", getComputedStyle(bars[at]).getPropertyValue("--v"));
    $(".guy", walker).setAttribute("class", `guy m-${FACE[g.outcome]}`);
    $(".read b", box).textContent = num(v);
    $(".read span", box).textContent = `${total ? "puncte" : "puncte pe rundă"}\n${place(g)}, ${when(g.at, { time: false }).toLowerCase()}`;
    $(".read .chip", box).dataset.game = g.id;
    plot.setAttribute("aria-valuenow", at + 1);
    plot.setAttribute("aria-valuetext", `${when(g.at)}: ${num(v)} ${total ? "puncte" : "puncte pe rundă"}, ${place(g)}`);
  };
  const draw = () => {
    const top = Math.max(1, ...shown.map(value)), mean = shown.reduce((s, g) => s + value(g), 0) / shown.length;
    bars.forEach((b, k) => b.style.setProperty("--v", value(shown[k]) / top));
    $("hr", plot).style.setProperty("--v", mean / top);
    $(".dash", box).textContent = `media ${num(mean)}`;
    $$("[data-total]", box).forEach((b) => b.setAttribute("aria-pressed", Boolean(b.dataset.total) === total));
    move(at);
  };
  const point = (e) => {
    if (e.type === "pointermove" && !e.buttons && e.pointerType !== "mouse") return;
    const r = plot.getBoundingClientRect();
    const i = clamp(Math.floor(((e.clientX - r.left) / r.width) * shown.length), 0, shown.length - 1);
    if (i !== at) move(i);
  };
  plot.addEventListener("pointerdown", point);
  plot.addEventListener("pointermove", point);
  plot.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true }); // altfel ar întoarce pagina
  plot.addEventListener("keydown", (e) => {
    const to = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: shown.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    move(to);
  });
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-total]");
    if (b) { total = Boolean(b.dataset.total); draw(); }
  });
  draw();
}

// ---------- performanță ----------

/** Cât de departe e o literă de media proprie: de la −2 (portocaliu) la 2 (lime). */
const heat = (average, mean) => { const k = mean ? average / mean - 1 : 0; return k > 0.15 ? 2 : k > 0.04 ? 1 : k < -0.15 ? -2 : k < -0.04 ? -1 : 0; };

function skills(s) {
  const duel = (id, text, k) => `<div class="${k}"><span>${text}</span><b>${labelOf(id)}</b><small>${num(s.categories[id].average)} puncte pe răspuns</small>${ICON[id]}</div>`;
  const played = Math.max(...Object.values(s.categories).map((c) => c.n)), left = ENOUGH.category - played;
  return `${s.best ? `<div class="duel">${duel(s.best, "Cea mai bună", "up")}${duel(s.worst, "Cea mai slabă", "down")}</div>` : `<p class="say">${left > 0 ? `Încă ${rounds(left)} și aflăm care e categoria ta cea mai bună.` : "Deocamdată, toate categoriile îți merg la fel."}</p>`}
    <div class="abc" role="group" aria-label="Alfabetul tău">${[...LETTERS.dificil].map((l) => {
      const x = s.letters[l];
      return `<button data-l="${l}" ${x ? `class="h${heat(x.average, s.total.average)}" aria-label="Litera ${l}, ${num(x.average)} puncte pe răspuns"` : `class="none" aria-label="Litera ${l}, nejucată"`}><b>${l}</b><small>${x ? num(x.average) : "–"}</small></button>`;
    }).join("")}<button data-l="" class="every"><b>Toate</b></button></div>
    <p class="scale"><span>sub</span><i class="h-2"></i><i class="h-1"></i><i class="h0"></i><i class="h1"></i><i class="h2"></i><span>peste media ta de ${num(s.total.average)} puncte</span></p>
    <div class="focus" aria-live="polite"></div>`;
}

const share = (c) => [["win", c.correct], ["loss", c.wrong], ["none", c.empty]].map(([k, n]) => (n ? `<i class="${k}" style="flex-grow:${n}"></i>` : "")).join("");
function focus(s, l, char) {
  const x = l ? s.letters[l] : s.total, h = l && x ? heat(x.average, s.total.average) : 0;
  if (!x) return `<header class="fh"><b class="none">${l}</b><p><strong>Încă nejucată</strong><span>Se colorează după prima rundă cu ${l}.</span></p><div class="buddy">${guy(char, "calm")}</div></header>`;
  const cats = l ? x.categories : s.categories;
  return `<header class="fh"><b class="h${l ? h : 0}${l ? "" : " az"}">${l ?? "A–Z"}</b><p><strong>${l ? rounds(x.rounds) : "Toate literele"}</strong><span>${num(x.average)} puncte pe răspuns, ${seconds(x.time)} în medie</span></p><div class="buddy">${guy(char, !l ? "happy" : h > 0 ? "win" : h < 0 ? "worry" : "happy")}</div></header>
    <div class="rates"><p><b>${percent(x.precision)}</b><span>precizie: corecte din completate</span></p><p><b>${percent(x.completion)}</b><span>completare: din toate răspunsurile</span></p></div>
    <p class="legend"><span class="win">${x.correct} ${x.correct === 1 ? "corect" : "corecte"}</span><span class="loss">${x.wrong} ${x.wrong === 1 ? "greșit" : "greșite"}</span><span class="none">${x.empty} ${x.empty === 1 ? "necompletat" : "necompletate"}</span></p>
    <ul class="cats">${CATEGORIES.map(({ id, label }) => {
      const c = cats[id];
      return `<li><span class="tile">${ICON[id]}</span><div><p><em>${label}</em><small>${c.time == null ? "" : `în ${seconds(c.time)}`}</small></p><div class="share" role="img" aria-label="${c.correct} corecte, ${c.wrong} greșite, ${c.empty} necompletate">${share(c)}</div></div><b>${percent(c.precision)}<small>precizie</small></b><b>${percent(c.completion)}<small>completare</small></b></li>`;
    }).join("")}</ul>`;
}

// ---------- stil de joc ----------

function style(s, char) {
  const { won, lost, tie, total } = s.contests, most = Math.max(s.gained, s.lost, 1), l = s.bestLetter;
  return `<div class="moves"><div class="halt"><svg viewBox="0 0 100 100" aria-hidden="true"><path fill="#fff" d="M30 1h40l29 29v40L70 99H30L1 70V30z"/><path fill="#ff6a1a" d="M32 6h36l26 26v36L68 94H32L6 68V32z"/></svg><b class="n" data-to="${s.stops}">${s.stops}</b><span>${s.stops === 1 ? "STOP apăsat" : "STOP-uri"}</span></div>
      <div class="swift"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${BOLT}"/></svg><b class="n" data-to="${s.fast}">${s.fast}</b><span>„Cel mai rapid”</span></div>
      <button class="buddy" type="button" aria-label="Salută personajul">${guy(char, s.stops || s.fast ? "shout" : "calm")}</button>
      <div class="echo"><i>=</i><b class="n" data-to="${s.same}">${s.same}</b><span>${noun(s.same, "răspuns identic", "răspunsuri identice")} cu ale altora</span></div></div>
    ${l ? `<button class="lucky" data-l="${l}"><b>${l}</b><span>Litera la care joci cel mai bine<small>${num(s.letters[l].average)} puncte pe răspuns, în ${rounds(s.letters[l].rounds)}</small></span></button>` : `<p class="hush">Litera ta cea mai bună apare după ce joci ${rounds(ENOUGH.letter)} cu aceeași literă.</p>`}
    <h2>${total ? many(total, "O contestație", "contestații") : "Nicio contestație"}</h2>
    ${total ? `<div class="score trio">${[["win", won, won === 1 ? "câștigată" : "câștigate"], ["loss", lost, lost === 1 ? "pierdută" : "pierdute"], ["draw", tie, tie === 1 ? "egalitate" : "egalități"]].map(([k, n, text]) => `<div class="${k}"><b>${n}</b><span>${text}</span></div>`).join("<i></i>")}</div>` : '<p class="hush">Când nu ești de acord cu un răspuns, atinge-l la prezentarea rezultatelor.</p>'}
    ${s.gained || s.lost ? `<div class="tug"><p><b>−${s.lost}</b><b>+${s.gained}</b></p><div aria-hidden="true"><i style="--k:${s.lost / most}"></i><i style="--k:${s.gained / most}"></i></div><p><span>puncte pierdute la vot</span><span>puncte câștigate la vot</span></p></div>` : ""}
    <h2>Răspunsurile tale de bază</h2>
    <ul class="words">${CATEGORIES.map(({ id, one }) => {
      const [first, ...rest] = s.words[id];
      if (!first) return `<li><div><span class="tile">${ICON[id]}</span><em class="none">${one}: niciun răspuns corect încă</em></div></li>`;
      const tag = rest.length ? ["button", 'aria-expanded="false"'] : ["div", ""];
      return `<li><${tag[0]} ${tag[1]}><span class="tile">${ICON[id]}</span><em>${esc(first.word)}</em><b>×${first.uses}</b></${tag[0]}>${rest.length ? `<p hidden>${rest.map((w) => `<span>${esc(w.word)} <b>×${w.uses}</b></span>`).join("")}</p>` : ""}</li>`;
    }).join("")}</ul>`;
}

// ---------- celelalte jocuri ----------

/** Jocurile de eliminare n-au puncte, ci: [cât pe partidă, recordul, cifra lor]. */
const KNOCK = {
  bomba: (m) => [[num(m.average, 1), "pase pe partidă"], [m.record, "cele mai multe"], [m.stops, m.stops === 1 ? "explozie" : "explozii"]],
  supravietuire: (m) => [[num(m.average, 1), "runde trecute"], [m.record, "cele mai multe"], [m.bonus, m.bonus === 1 ? "balon recuperat" : "baloane recuperate"]],
  lant: (m) => [[num(m.average, 1), "verigi pe partidă"], [m.record, "cele mai multe"], [m.stops, m.stops === 1 ? "lanț rupt" : "lanțuri rupte"]],
  ultimul: (m) => [[num(m.average, 1), "scaune pe partidă"], [m.record, "cele mai multe"], [m.finals, m.finals === 1 ? "finală" : "finale"]],
};
const LOSS = { lant: (me, name) => (me ? "Ai rupt lanțul" : `${name} a rupt lanțul`), bomba: (me, name) => (me ? "Ți-a explodat bomba" : `Bomba a explodat la ${name}`), ultimul: (me, name) => (me ? "Ai rămas fără scaun" : `Fără scaun: ${name}`) };
/** Cifra care ține doar de jocul acela. */
const OWN = { fulger: (m) => [m.bonus, "puncte din serii"], unic: (m) => [m.tens, "răspunsuri unice"], maraton: (m) => [m.tens, "răspunsuri unice"], telepatie: (m) => [m.bonus, "puncte din serii"], licitatie: (m) => [m.tens, "preziceri corecte"], alfabet: (m) => [m.tens, "litere cucerite"], ghiceste: (m) => [m.fast, "din primul indiciu"] };
const others = ({ modes, games }) => (modes.length ? `<div class="alte"><h2>Celelalte jocuri</h2>${games.length ? '<p class="hush">Cifrele de mai sus, performanța și stilul sunt doar din Clasic.</p>' : ""}<ul>${modes.map((m) => {
  const [n, text] = OWN[m.mode]?.(m) ?? [m.record, "record"];
  return `<li><h3>${modeOf(m)}<small>${many(m.wins, "o victorie", "victorii")} din ${many(m.games, "o partidă", "partide")}</small></h3>${(KNOCK[m.mode]?.(m) ?? [[num(m.average, 0), "pe partidă"], [m.record, "record"], [n, text]]).map(([v, l]) => `<p><b>${v}</b><span>${l}</span></p>`).join("")}</li>`;
}).join("")}</ul></div>` : "");

// ---------- istoric ----------

const row = (g) => `<li><button data-game="${g.id}" class="${g.outcome ?? "gone"}"><b class="pos" aria-label="${place(g)}">${g.rank ?? "–"}</b><span class="t"><em>${when(g.at)}</em><small>${rounds(g.rounds)}, ${modeOf(g)}${g.outcome ? "" : ", neclasată"}</small><span class="heads">${g.players.map((p) => `<i>${guy(p.char, p.seat === g.seat ? FACE[g.outcome] ?? "calm" : "calm")}<span>${p.seat === g.seat ? "Tu" : esc(p.name)}</span></i>`).join("")}</span></span><strong>${KNOCK[g.mode] ? "" : g.score}</strong></button></li>`;
const history = () => `<ul class="past">${list.games.map(row).join("")}</ul>${list.more ? '<button class="older">Partide mai vechi</button>' : ""}`;

// ---------- fără partide ----------

const EMPTY = [
  { line: "Podiumul e liber.", text: "Aici îți urmărești victoriile, recordul și evoluția scorurilor.", art: (c) => `<div class="stage podium0"><i>2</i><i>1</i><i>3</i>${guy(c, "happy")}</div>` },
  { line: "Tot alfabetul te așteaptă.", text: "Fiecare rundă jucată colorează o literă.", art: (c) => `<div class="stage"><div class="letters0">${[...LETTERS.dificil].map((l, i) => `<b style="--i:${i}">${l}</b>`).join("")}</div>${guy(c, "shout")}</div>` },
  { line: "Încă nu știu cum joci.", text: "STOP din prima sau contestații la fiecare rundă?", art: (c) => `<div class="stage moves0"><svg viewBox="0 0 100 100"><path d="M30 1h40l29 29v40L70 99H30L1 70V30z"/></svg><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11.5"/><path d="${BOLT}"/></svg>${guy(c, "calm")}</div>` },
  { line: "Nicio partidă încheiată.", text: "După fiecare partidă găsești aici clasamentul și răspunsurile tuturor.", art: (c) => `<div class="stage row0">${[0, 1, 2, 3].map((i) => guy((c + i * 3) % 10, i ? "calm" : "happy")).join("")}</div>` },
];
const empty = (i, char) => `<div class="void"><p class="say">${EMPTY[i].line}</p>${EMPTY[i].art(char)}<p class="hush">${EMPTY[i].text}</p></div>`;

// ---------- ecranele ----------

/** `kit`: ce au nevoie ecranele din app.js. */
export const statsScreens = ({ api, show, user, top, greet, pager, play }) => ({
  stats(ctx) {
    const { char } = user();
    ctx.el.innerHTML = `${top("Statistici", 'data-view="profile"')}<div class="view"><div class="track">${TABS.map(() => '<section class="scroll"></section>').join("")}</div></div><nav class="tabs" aria-label="Secțiuni">${TABS.map(([name, icon], i) => `<button data-i="${i}">${ICON[icon]}<span>${name}</span></button>`).join("")}</nav>`;
    const pages = ctx.$$("section");
    const paint = () => {
      const some = stats.games.length > 0;
      pages.forEach((p, i) => { p.innerHTML = (i < 3 ? some : list.games.length) ? [career, skills, style, history][i](stats, char) : empty(i, char); });
      pages[0].insertAdjacentHTML(stats.games.length ? "beforeend" : "afterbegin", others(stats)); // fără Clasic jucat, pagina goală le-ar împinge sub ecran
      if (some) {
        climb($(".climb", pages[0]), stats.games, char);
        choose(letter);
      } else if (!list.games.length) ctx.el.append(html('<div class="bar"><button class="go">Alege jocul</button></div>'));
      pages[3].scrollTop = scrolled;
      pager(ctx, tab, (i) => {
        tab = i;
        if (pages[i].classList.contains("in")) return;
        pages[i].classList.add("in");
        $$(".n", pages[i]).forEach((n) => count(n, Number(n.dataset.to), 900, 0));
        const buddy = $("button.buddy .guy", pages[i]);
        if (buddy && !calm) buddy.classList.add("jump");
      });
    };
    const choose = (l) => {
      letter = l;
      $$(".abc button", pages[1]).forEach((b) => b.setAttribute("aria-pressed", b.dataset.l === (l ?? "")));
      $(".focus", pages[1]).innerHTML = focus(stats, l, char);
      fitText($(".fh strong", pages[1]), 25, 17, () => $(".fh p", pages[1]).clientWidth);
    };
    const load = async () => {
      pages[tab].innerHTML = `<div class="load" role="status">${guy(char, "calm")}<p>Adun partidele</p></div>`;
      try {
        if (!stats) [stats, list] = await Promise.all([api("GET", "/stats"), api("GET", "/games")]);
        if (ctx.el.isConnected && user()) paint();
      } catch (e) {
        if (!ctx.el.isConnected) return;
        pages[tab].innerHTML = `<div class="load" role="status">${guy(char, "worry")}<p>${esc(e.message)}</p><button class="chip retry">Încearcă din nou</button></div>`;
      }
    };
    ctx.on("click", ".retry", load);
    ctx.on("click", ".go", () => play());
    ctx.on("click", "button.buddy", (b) => greet(ctx, b, char, "happy"));
    ctx.on("click", ".abc button", (b) => choose(b.dataset.l && b.dataset.l !== letter ? b.dataset.l : null));
    ctx.on("click", ".lucky", (b) => { choose(b.dataset.l); pages[1].scrollTop = 0; ctx.$('[data-i="1"]').click(); });
    ctx.on("click", ".words button", (b) => {
      const more = b.nextElementSibling;
      more.hidden = !more.hidden;
      b.setAttribute("aria-expanded", !more.hidden);
    });
    ctx.on("click", ".older", async (b) => {
      b.disabled = true;
      try {
        const next = await api("GET", `/games?before=${list.games.at(-1).at}`);
        list = { games: [...list.games, ...next.games], more: next.more };
        const at = pages[3].scrollTop;
        pages[3].innerHTML = history();
        pages[3].scrollTop = at;
      } catch (e) { b.disabled = false; b.textContent = e.message; }
    });
    ctx.on("click", "[data-game]", (b) => { opened = b.dataset.game; openedRound = Number(b.dataset.round ?? 0); scrolled = pages[3].scrollTop; show("game"); });
    load();
  },

  game(ctx) {
    const { char } = user();
    ctx.el.innerHTML = `${top("Partida", 'data-view="stats"')}<div class="view"><div class="load" role="status">${guy(char, "calm")}<p>Deschid partida</p></div></div>`;
    const paint = (g) => {
      const nameOf = (p) => (p.seat === g.me ? "Tu" : esc(p.name)), by = (seat) => g.players.find((p) => p.seat === seat);
      const knock = Boolean(KNOCK[g.mode]), auction = g.mode === "licitatie", riddle = g.mode === "ghiceste", best = Math.max(1, ...g.players.map((p) => p.score)), ranked = g.players.filter((p) => p.outcome), winners = ranked.filter((p) => p.rank === 1);
      const title = !ranked.length ? "Fără clasament" : winners.length > 1 ? "Egalitate" : winners[0].seat === g.me ? "Ai câștigat" : `Câștigă ${esc(winners[0].name)}`;
      const final = `<section class="scroll"><h2>${title}</h2><p class="hush">${rounds(g.rounds.length)}, ${modeOf(g)}</p><ol class="run in" style="--n:${g.players.length}">${g.players.map((p) => `<li class="${p.outcome ? "" : "off"}" style="--w:${Math.max(0, p.score) / best};--w0:0;--from:0;--t:${TINT[p.char]}"><div class="lane"><span><em>${p.rank ? `${p.rank}. ` : ""}${nameOf(p)}</em></span></div><div class="rider">${guy(p.char, p.rank === 1 ? "win" : p.outcome ? "calm" : "worry")}</div><b>${p.score}</b>${p.outcome || !ranked.length ? "" : "<small>a ieșit</small>"}</li>`).join("")}</ol></section>`;
      // La Fulger runda are câte o literă de categorie, la Maraton niciuna.
      const letterAt = (r, cat) => (r.letter.length > 1 ? r.letter[CATEGORIES.findIndex((c) => c.id === cat)] : r.letter), signOf = (r) => (r.letter.length === 1 && !knock ? r.letter : r.n);
      const answer = (r, cat, contest) => (a) => {
        const p = by(a.seat), guess = auction && !a.key && a.status !== "empty", voted = guess ? null : a.status === "valid" && (a.points || g.mode !== "classic") ? null : contest(a); // votul despre o formă greșită nu privește forma din dicționar
        const note = guess ? (a.points ? "A prezis bine" : "N-a prezis bine") : voted ? { accepted: "Acceptat prin vot", rejected: "Respins prin vot", tie: "Vot la egalitate" }[voted.verdict]
          : { corrected: `Corectat: ${a.name}`, unknown: riddle ? "N-a ghicit" : "Nu e în dicționar", empty: knock || riddle ? "Fără răspuns la timp" : auction ? "N-a dat câte a promis" : "", provisional: "Trecut necontestat", invalid: letterAt(r, cat) ? `Nu se potrivește la ${letterAt(r, cat)}` : "Nu se potrivește" }[a.status] ?? (a.status === "valid" && !a.points ? (g.mode === "maraton" ? "Repetat" : g.mode === "unic" ? "Scris și de altcineva" : "") : "");
        return `<li class="p${a.points}${a.seat === g.me ? " mine" : ""}${a.status === "empty" ? " blank" : ""}">${guy(p.char, a.points >= 10 ? "win" : a.points ? "happy" : "worry")}<span class="t"><small>${nameOf(p)}</small><em>${esc(a.value) || "nimic"}</em>${note ? `<small class="v${voted ? " vote" : ""}">${esc(note)}</small>` : ""}</span><b>${knock ? "" : a.points}${a.bonus ? `<i class="foc">+${a.bonus}</i>` : ""}</b></li>`;
      };
      const round = (r) => {
        const answers = g.answers.filter((a) => a.n === r.n), sum = (seat) => answers.reduce((s, a) => s + (a.seat === seat ? a.points + a.bonus : 0), 0);
        const present = g.players.filter((p) => answers.some((a) => a.seat === p.seat)).map((p) => ({ ...p, sum: sum(p.seat) })).sort((a, b) => b.sum - a.sum);
        const stop = r.stop && by(r.stop);
        return `<section class="scroll"><header class="rh"><b>${signOf(r)}</b><p><strong>Runda ${r.n} din ${g.rounds.length}</strong><span>${knock ? (stop ? LOSS[g.mode](stop.seat === g.me, esc(stop.name)) : g.mode === "supravietuire" ? "Au răspuns toți deodată" : "Nimeni n-a pierdut") : auction ? (stop ? `A câștigat licitația: ${nameOf(stop)}` : "Nimeni n-a licitat") : ["telepatie", "maraton", "alfabet", "ghiceste"].includes(g.mode) ? "Toți deodată" : stop ? (stop.seat === g.me ? "Ai apăsat STOP" : `${esc(stop.name)} a apăsat STOP`) : "Până la expirarea timpului"}</span></p></header>
          <ul class="took">${present.map((p) => `<li>${guy(p.char, p.sum === present[0].sum && p.sum ? "win" : "calm")}<b>${p.sum}</b><span>${nameOf(p)}</span></li>`).join("")}</ul>
          ${[...(riddle ? [{ id: "ghiceste", label: esc(answers.find((a) => a.name)?.name ?? "Fără răspuns"), art: "lupa" }] : []), ...CATEGORIES, ...g.cats, ...LIBRARY.filter((c) => !CATEGORIES.some((x) => x.id === c.id) && !g.cats.some((x) => x.id === c.id))].map(({ id, label, art }) => {
            const rows = answers.filter((a) => a.cat === id), contest = (a) => g.contests.find((c) => c.n === r.n && c.cat === id && c.key === a.key);
            return rows.length ? `<h3><span class="tile">${ICON[id] ?? `<img src="/img/obj/${art}.webp" alt="">`}</span>${label}${r.letter.length > 1 || (knock && r.letter) ? ` cu ${letterAt(r, id)}` : ""}</h3><ul class="versus">${rows.map(answer(r, id, contest)).join("")}</ul>` : "";
          }).join("")}</section>`;
      };
      ctx.$(".top h1").textContent = when(g.at, { long: true });
      ctx.$(".view").innerHTML = `<div class="track">${final}${g.rounds.map(round).join("")}</div>`;
      ctx.el.append(html(`<nav class="tabs" aria-label="Runde"><button data-i="0">Final</button>${g.rounds.map((r, i) => `<button data-i="${i + 1}" aria-label="Runda ${r.n}${r.letter.length === 1 ? `, litera ${r.letter}` : ""}">${signOf(r)}</button>`).join("")}</nav>`));
      fitText(ctx.$("h2"), 40, 24, () => ctx.$("h2").clientWidth);
      pager(ctx, openedRound, (i) => ctx.$$(".tabs button")[i].scrollIntoView({ inline: "center", block: "nearest", behavior: calm ? "auto" : "smooth" }));
    };
    api("GET", `/games/${opened}`).then((g) => { if (ctx.el.isConnected && user()) paint(g); }, (e) => {
      if (ctx.el.isConnected) ctx.$(".view").innerHTML = `<div class="load" role="status">${guy(char, "worry")}<p>${esc(e.message)}</p></div>`;
    });
  },
});
