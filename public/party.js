// Party pe telefon: configurarea turneului, clasamentul dintre jocuri, votul, anunțul jocului următor și podiumul final. Jocurile își păstrează ecranele lor.
import { GAMES } from "./shared/games.js";
import { COUNT, LENGTHS, MODES, PARTY, capOf, configure, fits, minutesOf, partyDefaults, planOf, standingsOf } from "./shared/party.js";
import { COLOR, band, closeSheet, colorOf, label, on, openSheet, sceneOf, sheetHead } from "./arcade.js";
import { ICON, TINT } from "./art.js";
import { EXIT } from "./flat.js";
import { face, guy3d, hop } from "./guy3d.js";
import { particles } from "./games/knockout.js";
import { $, calm, clamp, esc, fitText } from "./ui.js";

const VIOLET = "#7a4dff";
/** Jumătățile vin de la egalități: „3,5”. */
const num = (n) => String(n).replace(".", ",");
const points = (n) => (n === 1 ? "1 punct" : `${num(n)} ${n % 1 || (n < 20 && n >= 0) ? "" : "de "}puncte`);
const listOf = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} și ${names.at(-1)}`);
const HOW = { manual: "alese de gazdă", random: "la întâmplare", vote: "prin vot" };
const summary = (s) => `${s.count} jocuri ${HOW[s.pick]}, durată ${LENGTHS[s.length].toLowerCase()}`;
const about = (s) => `${s.count} jocuri, cam ${minutesOf(s)} min`;

/** Rândul Party din lobby. */
export const partyBand = (settings, extra) => `<button class="banda" type="button" data-pick style="${on(VIOLET)}"><span class="fata"><span class="txt"><b class="tt">Party</b><small>${about(settings)}</small></span><img src="/img/scene/party.webp" alt="">${extra}</span></button>`;

/** Un joc ca piesă: în configurare și la vot. */
const piece = (mode, { attr, pressed, badge = "", sub = "", off = false }) => `<button type="button" class="piesa" ${attr} aria-pressed="${pressed}" ${off ? "disabled" : ""} style="${colorOf(mode)}">${sceneOf(mode)}<b>${GAMES[mode].name}</b>${sub ? `<small>${sub}</small>` : ""}${badge ? `<i class="semn5">${badge}</i>` : ""}</button>`;

/** `n`: câți sunt în cameră, dacă se știe. */
function form(s, n) {
  const row = (name, key, values, cls = "") => `<div class="setare ${cls}" role="group" aria-label="${name}"><span>${name}</span><div>${values.map(([v, text]) => `<button type="button" data-party="${key}" data-v="${v}" aria-pressed="${s[key] === v}">${text}</button>`).join("")}</div></div>`;
  const own = s.pick === "manual";
  return `<div class="setari">${row("Câte jocuri", "count", COUNT.map((c) => [c, c]), "cinci")}${row("Cum le alegem", "pick", [["manual", "Le aleg eu"], ["random", "La întâmplare"], ["vote", "Prin vot"]])}${row("Durata", "length", Object.entries(LENGTHS))}
    <div class="setare" role="group" aria-label="Jocurile"><span>${own ? `Jocurile, în ordinea atingerii: ${Math.min(s.list.length, s.count)} din ${s.count}` : `Jocuri eligibile: ${s.games.length}`}</span><div class="piese">${MODES.map((mode) => {
      const at = s.list.indexOf(mode), pressed = own ? at >= 0 && at < s.count : s.games.includes(mode), [least] = GAMES[mode].players;
      return piece(mode, { attr: `data-party="mode" data-v="${mode}"`, pressed, badge: pressed ? (own ? at + 1 : ICON.check) : "", sub: n && !fits(mode, n) ? `nu merge în ${n}` : least > 2 ? `de la ${least} jucători` : "" });
    }).join("")}</div></div></div><p class="cat5">Cam ${minutesOf(s)} de minute, fără nicio limită scoasă.</p>`;
}
const RULES = ["La fiecare joc, primul ia atâtea puncte Party câți jucători sunteți, următorul cu unul mai puțin, iar ultimul, un punct.", "La egalitate, punctele locurilor ocupate se împart. Scorul din joc nu se adună.", "Cine iese în timpul unui joc nu ia puncte la el.", "Cine intră după start privește până la următorul turneu."];
const rules = `<ul class="reguli" style="--k:#ffd21a">${RULES.map((x) => `<li>${x}</li>`).join("")}</ul>`;

/** `kit`: ce dă app.js. `create()`: deschide camera cu setările de aici. */
export function partyKit({ state: current, me: mine, send, note, ask, route, serverNow, isHost, create, creating }) {
  let settings = partyDefaults(); // configurarea dinaintea camerei
  let skipped = null; // jocul al cărui podium l-am închis deja
  let timer = 0, configure2 = false;
  const nameOf = (p) => (p.id === mine() ? "Tu" : esc(p.name));
  const participants = () => current().players.filter((p) => !p.watching);

  /** Ce schimbă o atingere; null dacă nu se poate. */
  function change(s, { party: key, v }) {
    if (key === "count") return { count: Number(v), list: s.list.slice(0, Number(v)) };
    if (key !== "mode") return { [key]: v };
    if (s.pick === "manual") {
      if (s.list.includes(v)) return { list: s.list.filter((m) => m !== v) };
      return s.list.length < s.count ? { list: [...s.list, v] } : note(`Ai ales deja ${s.count} jocuri. Scoate unul întâi.`);
    }
    if (!s.games.includes(v)) return { games: MODES.filter((m) => m === v || s.games.includes(m)) };
    return s.games.length > PARTY.least ? { games: s.games.filter((m) => m !== v) } : note(`Rămân cel puțin ${PARTY.least} jocuri.`);
  }

  // ---------- foile de jos ----------

  function configSheet() {
    openSheet(() => {
      const { party, players } = current() ?? {};
      if (!party || party.run) return "";
      const { settings: s } = party;
      return `${sheetHead("Turneul Party")}<div class="curge corpul">${isHost() ? form(s, players.length) : `<p class="alese">${summary(s)}</p><ul class="program5">${(s.pick === "manual" ? s.list : s.games).map((m) => step(m, "")).join("")}</ul>`}${rules}</div>`;
    }, "Turneul Party", "foaie");
  }
  $("#sheet").addEventListener("click", (e) => {
    const b = e.target.closest("#sheet [data-party]"), next = b && change(current().party.settings, b.dataset);
    if (next) send("party", { settings: next });
    if (e.target.closest("#sheet .incheie")) { closeSheet(); finish(); }
  });
  const finish = () => ask("Închei turneul pentru toți?", "Închei", () => send(current().party.run.games.length ? "end" : "rematch"));
  const step = (mode, text, cls = "") => `<li class="${cls}" style="${mode ? colorOf(mode) : "--c:#fff"}">${mode ? sceneOf(mode) : '<img src="/img/obj/intrebare.webp" alt="">'}<span><b>${mode ? GAMES[mode].name : "Încă nedecis"}</b>${text ? `<small>${text}</small>` : ""}</span></li>`;
  /** Cine a câștigat un joc deja jucat. */
  const winnersOf = (run, g) => { const best = Math.max(...Object.values(g.points)); return listOf(run.people.filter((p) => g.points[p.id] === best).map(nameOf)); };
  function programSheet() {
    openSheet(() => {
      const run = current()?.party?.run;
      if (!run) return "";
      const k = run.games.length;
      return `${sheetHead("Programul")}<div class="curge corpul"><ol class="program5">${run.schedule.map((mode, i) => step(mode, i < k ? `Câștigă: ${winnersOf(run, run.games[i])}` : i === k ? (mode ? "Urmează" : "Se votează acum") : mode ? "" : "Se alege prin vot", i < k ? "jucat" : i === k ? "urmeaza5" : "")).join("")}</ol>${isHost() && !run.over ? '<button type="button" class="leg incheie">Încheie turneul</button>' : ""}</div>`;
    }, "Programul turneului", "foaie");
  }

  // ---------- ecrane ----------

  const screens = {
    /** Configurarea, înaintea camerei. */
    party(ctx) {
      ctx.el.classList.add("joc", "intra-jos");
      ctx.el.innerHTML = `<div class="coperta" style="${on(VIOLET)}"><button class="inapoi" data-view="home" aria-label="Înapoi">${ICON.back}</button><h1 class="gros">Party</h1><img src="/img/scene/party.webp" alt=""></div>
        <div class="curge"><div class="fisa" style="--k:#ffd21a"><p>Mai multe jocuri la rând, în aceeași cameră, cu un singur clasament. La final, cupa.</p><div class="forma"></div>${rules}</div></div><div class="bara"><button class="ok"></button></div>`;
      const title = ctx.$(".gros"), body = ctx.$(".forma"), ok = ctx.$(".ok");
      title.style.fontSize = `${Math.min(80, ctx.el.clientHeight * 0.1)}px`;
      ctx.$(".coperta img").style.height = `calc(100% - ${title.offsetHeight + 34}px - var(--sa) - var(--d)*.5)`;
      const update = () => {
        const { error } = planOf(settings, 4);
        ok.disabled = Boolean(error) || creating();
        ok.innerHTML = error ?? label("Deschide camera", "next");
      };
      const paint = () => { body.innerHTML = form(settings); update(); };
      ctx.on("click", "[data-party]", (b) => {
        const next = change(settings, b.dataset);
        if (!next) return;
        settings = configure(settings, next);
        paint();
        ctx.$(`[data-party="${b.dataset.party}"][data-v="${b.dataset.v}"]`).focus({ preventScroll: true });
      });
      ctx.on("click", ".ok", create);
      paint();
      return update;
    },

    /** Între jocuri: întâi punctele câștigate, apoi fiecare își ia locul nou. Aici se votează și se confirmă. */
    turneu(ctx) {
      const { run } = current().party, { people, games } = run, last = games.at(-1), ids = people.map((p) => p.id), k = games.length;
      const before = standingsOf(ids, games.slice(0, -1)), now = standingsOf(ids, games);
      // Cine a revenit târziu sau are animațiile oprite vede direct rezultatul.
      const still = calm || !last || serverNow() > run.at + PARTY.podium + 6000;
      ctx.el.innerHTML = `<header class="bord">${EXIT}<h1 class="tt">${last ? "Clasament" : "Party"}</h1><button class="cip programul" type="button">Programul</button></header>
        <button class="traseu programul" type="button" aria-label="Programul: jocul ${k + 1} din ${run.schedule.length}" style="--n:${run.schedule.length > 6 ? Math.ceil(run.schedule.length / 2) : run.schedule.length}"></button>
        <ol class="clasa"></ol><div class="urma"></div><p class="nota" role="status"></p><div class="bara"><button class="gata5"></button></div>`;
      const list = ctx.$(".clasa"), track = ctx.$(".traseu"), next = ctx.$(".urma"), said = ctx.$(".nota"), go = ctx.$(".gata5"), rows = new Map();
      list.innerHTML = before.map(({ id }) => { const p = people.find((x) => x.id === id); return `<li data-p="${id}" class="${id === mine() ? "eu" : ""}" style="--c:${TINT[p.char]}"><b class="tt loc5"></b><i class="semn6" role="img" aria-label="Gata">${ICON.check}</i>${guy3d(p.char, "happy", { size: "mid" })}<em>${nameOf(p)}</em><i class="plus5"></i><strong class="tt"></strong></li>`; }).join("");
      for (const li of list.children) rows.set(li.dataset.p, li);
      let shown = before;
      const place = () => {
        const h = Math.max(27, Math.min(74, list.clientHeight / people.length)); // pe ecranele foarte mici, lista se derulează
        list.style.setProperty("--h", `${h}px`);
        shown.forEach(({ id }, i) => rows.get(id).style.setProperty("--y", `${i * h}px`));
      };
      const put = (table) => { shown = table; for (const { id, points: n, rank } of table) { $(".loc5", rows.get(id)).textContent = last && (table === now || k > 1) ? rank : ""; $("strong", rows.get(id)).textContent = last ? num(n) : ""; } place(); };
      const gain = (id) => { const li = rows.get(id), n = last.points[id]; $(".plus5", li).textContent = n ? `+${num(n)}` : last.gone.includes(id) ? "a ieșit" : "0"; li.classList.add("primit"); $("strong", li).textContent = num(now.find((p) => p.id === id).points); };
      put(still ? now : before);
      const sized = new ResizeObserver(place);
      sized.observe(list);
      ctx.cleanup(() => sized.disconnect());
      ctx.after(30, () => list.classList.add("viu"));
      if (last && still) ids.forEach(gain);
      else if (last) {
        // De la cel mai mic câștig la cel mai mare, apoi schimbul de locuri.
        const order = [...ids].sort((a, b) => (last.points[a] ?? 0) - (last.points[b] ?? 0)), pace = Math.min(420, 2400 / ids.length), swap = 700 + order.length * pace + 500, best = last.points[order.at(-1)];
        order.forEach((id, i) => ctx.after(700 + i * pace, () => { gain(id); const g = $(".g", rows.get(id)); hop(g); if (last.points[id] === best) face(g, "win", 1600); }));
        ctx.after(swap, () => {
          const was = new Map(before.map((p, i) => [p.id, i]));
          put(now);
          now.forEach((p, i) => { const g = $(".g", rows.get(p.id)), d = was.get(p.id) - i; if (!d) return; rows.get(p.id).classList.toggle("urca5", d > 0); face(g, d > 0 ? "win" : "worry", 1500); if (d > 0) hop(g); });
        });
      }

      const update = () => {
        const { party: { run }, players, picked } = current(), here = participants(), ready = here.filter((p) => run.ready.includes(p.id)).length, me = here.find((p) => p.id === mine()), confirmed = run.ready.includes(mine()), host = isHost(), enough = here.filter((p) => p.online).length > 1;
        const tiles = run.schedule.map((mode, i) => `<i class="${i < k ? "jucat" : i === k ? "urmeaza5" : ""}" style="${mode ? `--c:${COLOR[mode]}` : ""}">${mode ? sceneOf(mode) : "?"}${i < k ? `<b>${ICON.check}</b>` : ""}</i>`).join("");
        if (track.drawn !== tiles) track.innerHTML = track.drawn = tiles;
        for (const [id, li] of rows) {
          const p = players.find((x) => x.id === id);
          li.classList.toggle("dus", !p?.online);
          li.classList.toggle("gata", run.ready.includes(id));
        }
        const mode = run.schedule[k], str = run.options.length
          ? `<h2 class="tt">${k ? "Ce jucăm mai departe?" : "Cu ce începem?"}</h2><div class="piese">${run.options.map((m) => piece(m, { attr: `data-vot="${m}"`, pressed: picked === m, badge: picked === m ? ICON.check : "", off: !me })).join("")}</div>`
          : mode ? band(mode, { attr: 'data-programul', sub: `Urmează, jocul ${k + 1} din ${run.schedule.length}` }) : "";
        if (next.drawn !== str) next.innerHTML = next.drawn = str;
        next.classList.toggle("slot", !run.options.length);
        said.textContent = !me ? "Privești până la următorul turneu." : run.options.length ? `Vot secret. ${here.filter((p) => run.picked.includes(p.id)).length} din ${here.length} au votat.` : ready ? `Gata ${ready} din ${here.length}` : "";
        const force = host && (confirmed || !me);
        go.disabled = !enough || (!force && (confirmed || !me));
        go.dataset.t = force ? "start" : "ready";
        const text = !enough ? "Mai trebuie un jucător conectat" : force ? label("Pornește acum", "next") : !me ? "Aștepți jocul următor" : confirmed ? `Aștept ceilalți, ${ready} din ${here.length}` : label("Gata", "check");
        if (go.drawn !== text) go.innerHTML = go.drawn = text;
      };
      ctx.on("click", ".gata5", () => send(go.dataset.t));
      ctx.on("click", "[data-vot]", (b) => send("pick", { mode: b.dataset.vot }));
      ctx.on("click", ".programul,[data-programul]", programSheet);
      update();
      return update;
    },

    /** Anunțul jocului, cât ecranul. */
    urmeaza(ctx) {
      const { run, settings: { length } } = current().party, k = run.games.length, mode = run.schedule[k], g = GAMES[mode], cap = capOf(mode, length), votes = run.choice && run.choice.counts[run.choice.options.indexOf(mode)];
      ctx.el.innerHTML = `<div class="plansa anunt" style="${colorOf(mode)}"><header class="bord">${EXIT}<p class="tt">Jocul ${k + 1} din ${run.schedule.length}</p></header><h1 class="gros">${g.name.replaceAll(" ", "<br>")}</h1>${sceneOf(mode)}</div><div class="fitil"><i></i></div>
        <div class="sub5"><p class="tt">${g.short}</p><small>${votes == null ? (cap ? `Cel mult ${cap} minute` : "") : votes ? `Ales cu ${votes === 1 ? "un vot" : `${votes} voturi`}` : "N-a votat nimeni, a ales norocul"}</small><div class="votanti" style="--n:${run.people.length}">${run.people.filter((p) => !p.left).map((p) => `<span class="votat">${guy3d(p.char, "happy")}</span>`).join("")}</div><button type="button" class="leg incheie5" hidden>Încheie turneul</button></div>`;
      const title = ctx.$(".gros"), small = ctx.$("small"), end = ctx.$(".incheie5"), fuse = ctx.$(".fitil"), usual = small.textContent;
      fitText(title, Math.min(84, ctx.el.clientHeight * 0.1), 26, () => ctx.el.clientWidth - 44);
      ctx.$(".anunt>img").style.height = `calc(100% - ${title.offsetTop + title.offsetHeight + 8}px - var(--d))`;
      const update = () => {
        const { starts } = current().party.run;
        end.hidden = Boolean(starts) || !isHost();
        small.textContent = starts ? usual : "Așteptăm să revină ceilalți.";
      };
      ctx.on("click", ".incheie5", finish);
      ctx.raf(() => { const { starts } = current().party?.run ?? {}; fuse.style.setProperty("--k", starts ? clamp((starts - serverNow()) / PARTY.intro, 0, 1) : 1); });
      if (!calm) ctx.$$(".votanti .g").forEach((x, i) => ctx.after(500 + i * 110, () => { hop(x); face(x, "win", 900); }));
      update();
      return update;
    },

    /** Podiumul Party: fiecare pe treapta locului lui, deci la egalitate sunt mai multe trepte la fel, fiecare câștigător cu cupa lui. */
    campioni(ctx) {
      const { run } = current().party, { people, games } = run, person = (id) => people.find((p) => p.id === id), rank = standingsOf(people.map((p) => p.id), games), winners = rank.filter((p) => p.rank === 1), tie = winners.length > 1;
      const steps = [...winners];
      rank.filter((p) => p.rank > 1 && p.rank <= 3).forEach((p, i) => (i % 2 ? steps.push(p) : steps.unshift(p)));
      const who = winners.map((p) => nameOf(person(p.id))).sort((a, b) => (b === "Tu") - (a === "Tu")), won = winners.some((p) => p.id === mine());
      ctx.el.classList.add("final3", "final5");
      ctx.el.innerHTML = `<div class="plansa scena3 gala" style="${on(VIOLET)}"><i class="raze" aria-hidden="true"></i><img class="arcada" src="/img/obj/arcada.webp" alt=""><header class="bord">${EXIT}<div class="titlu3"><h1 class="gros">${tie ? "Egalitate" : won ? "Ai câștigat" : who[0]}</h1><p class="tt">${tie ? `${listOf(who)}, cu ${points(winners[0].points)}` : `${won ? "" : "câștigă "}Party cu ${points(winners[0].points)}`}</p></div></header>
        <div class="trepte5">${steps.map((p) => `<div class="om5 r${p.rank}">${p.rank === 1 ? '<img class="cupa5" src="/img/obj/cupa-party.webp" alt="">' : ""}${guy3d(person(p.id).char, "happy", { size: "mid", crown: p.rank === 1 })}<img class="treapta" src="/img/obj/party-${p.rank}.webp" alt=""><b style="--c:${TINT[person(p.id).char]}">${nameOf(person(p.id))}</b></div>`).join("")}</div><canvas aria-hidden="true"></canvas></div>
        <div class="curge"><header class="cap5"><h2 class="tt">Clasamentul Party</h2><button type="button" class="cip programul">Jocurile</button></header><ol class="rez5">${rank.map((p) => { const { char, left } = person(p.id); return `<li class="${p.id === mine() ? "eu" : ""}" style="--c:${TINT[char]}"><b class="tt">${p.rank}</b>${guy3d(char, p.rank === 1 ? "win" : "happy")}<div><p><em>${nameOf(person(p.id))}</em>${left ? "<small>a ieșit</small>" : ""}<strong class="tt">${num(p.points)}</strong></p><ul>${games.map((g) => { const n = g.points[p.id], text = n != null ? num(n) : g.gone.includes(p.id) ? "0" : "–"; return `<li style="--c:${COLOR[g.mode]}" aria-label="${GAMES[g.mode].name}: ${text}">${sceneOf(g.mode)}<b>${text}</b></li>`; }).join("")}</ul></div></li>`; }).join("")}</ol><p class="mijloc"><button type="button" class="leg lobby5" hidden>Înapoi în lobby</button></p></div>
        <div class="bara"><button class="again"></button><button class="alb alta5" hidden><span>Schimbă turneul</span></button></div>`;
      const box = ctx.$(".gala"), stage = ctx.$(".trepte5"), title = ctx.$("h1"), dust = particles(ctx.$("canvas")), first = ctx.$$(".r1 .g"), rest = ctx.$$(".om5:not(.r1) .g");
      fitText(title, Math.min(54, box.clientHeight * 0.14), 24, () => box.clientWidth - 84);
      const fit = () => {
        const W = box.clientWidth, H = box.clientHeight, top = ctx.$(".titlu3").getBoundingClientRect().bottom - box.getBoundingClientRect().top;
        dust.resize(W, H);
        box.style.setProperty("--sus", `${top}px`);
        stage.style.setProperty("--u", `${Math.min((W * 0.94) / steps.length, (H - top - 52) / 2.75, 128)}px`);
      };
      const sized = new ResizeObserver(fit);
      sized.observe(box);
      ctx.cleanup(() => sized.disconnect());
      fit();
      const COLORS = ["#ffd21a", "#c6ff1a", "#fff", "#ff5fa8", "#ff6a1a", ...winners.map((p) => TINT[person(p.id).char])];
      const party = () => {
        const W = box.clientWidth, H = box.clientHeight;
        for (const x of [0.04, 0.96]) dust.burst({ x: W * x, y: H * 0.85, n: 46, colors: COLORS, speed: [320, 860], angle: [-Math.PI / 2 - (x - 0.5) * 1.1, 0.5], size: [6, 14], gravity: 620, life: [1.8, 3], kind: "bit" });
      };
      const rain = () => dust.burst({ x: box.clientWidth * Math.random(), y: -10, n: 5, colors: COLORS, speed: [20, 120], angle: [Math.PI / 2, 1.2], size: [6, 12], gravity: 90, life: [3, 5], kind: "bit" });
      // Locul trei, doi, apoi câștigătorii și cupa: treptele urcă din CSS, în același ritm.
      ctx.after(calm ? 0 : 2300, () => { party(); first.forEach((g) => { hop(g); face(g, "win"); }); rest.forEach((g) => face(g, "clapA")); });
      if (!calm) {
        [3400, 5200, 7600].forEach((ms) => ctx.after(ms, () => { party(); first.forEach(hop); }));
        let n = 0;
        const beat = setInterval(() => { if (++n < 10) return; first.forEach((g, i) => face(g, (n + i) % 2 ? "waveA" : "waveB")); rest.forEach((g) => face(g, n % 2 ? "clapA" : "clapB")); if (n % 2) rain(); }, 240);
        ctx.cleanup(() => clearInterval(beat));
        ctx.after(14_000, () => { clearInterval(beat); first.forEach((g) => face(g, "win")); rest.forEach((g) => face(g, "happy")); });
      }
      ctx.raf((dt) => { dust.step(dt); });
      ctx.on("click", ".again", () => send("rematch", { again: true }));
      ctx.on("click", ".alta5", () => { configure2 = true; send("rematch"); });
      ctx.on("click", ".lobby5", () => send("rematch"));
      ctx.on("click", ".programul", programSheet);
      const update = () => {
        const host = isHost(), again = ctx.$(".again");
        again.disabled = !host;
        again.innerHTML = host ? "<span>Revanșă</span>" : "Revanșa o pornește gazda";
        ctx.$(".alta5").hidden = ctx.$(".lobby5").hidden = !host;
      };
      update();
      return update;
    },
  };

  return {
    screens, configSheet, summary: () => summary(current().party.settings),
    settings: () => settings,
    /** De ce nu se poate porni, sau "". */
    why: () => planOf(current().party.settings, current().players.length).error ?? "",
    /** Între jocuri: `game()` arată podiumul jocului abia încheiat, cât mai e timp pentru el. */
    route(open, game) {
      const { phase, seq, party: { run } } = current();
      clearTimeout(timer);
      if (phase === "party") return open(run.schedule[run.games.length] ? "urmeaza" : "turneu", seq);
      const left = run.at + PARTY.podium - serverNow();
      if (left > 0 && skipped !== run.at) { timer = setTimeout(() => { if (current()) route(); }, left + 40); return game(); }
      open(run.over ? "campioni" : "turneu", seq);
    },
    skip() { skipped = current().party.run.at; route(); },
    /** După „Schimbă turneul”, lobby-ul se deschide cu foaia de configurare. */
    arrived() { if (configure2 && current().phase === "lobby") { configure2 = false; configSheet(); } },
    reset() { clearTimeout(timer); skipped = null; configure2 = false; },
  };
}
