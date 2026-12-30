// Ghicește: lupa ține punctele care se mai pot lua, iar indiciile apar pe rând sub ea. Răspunsul vine de la server abia când runda s-a încheiat.
import { TINT } from "../art.js";
import { CLUES } from "../shared/knockout.js";
import { face, glance, guy3d, hop } from "../guy3d.js";
import { many } from "../stats.js";
import { $, calm, clamp, count, esc, fitText, html, replay, shake } from "../ui.js";
import { knockoutUI } from "./knockout.js";
import { RULE, summaryOf } from "./rounds.js";

export const OPTIONS = { rounds: RULE.rounds };
export const summary = summaryOf(OPTIONS);

const STILL = 1500;
const REVEAL = 900, RANKING = 5000; // de la finalul rundei: când se arată răspunsul și când vine clasamentul, în ms
const LAST = CLUES.points.length;
const worth = (step) => CLUES.points[step - 1] ?? 0;
const points = (n) => many(n, "un punct", "puncte");

function scene(stage) {
  const { ctx, field, dust } = stage;
  field.innerHTML = `<div class="semne7" aria-hidden="true">${["mov", "alb", "galben", "alb", "mov"].map((c, i) => `<img src="/img/obj/semn-${c}.webp" alt="" style="--i:${i}">`).join("")}</div>
    <div class="lupa7"><img src="/img/obj/lupa.webp" alt=""><b class="tt"></b></div><div class="eu7"></div><ol class="indicii7"></ol><div class="raspuns7" hidden></div><div class="clasament7" hidden></div>`;
  const lens = ctx.$(".lupa7"), value = $("b", lens), own = ctx.$(".eu7"), list = ctx.$(".indicii7"), answer = ctx.$(".raspuns7"), ranking = ctx.$(".clasament7");
  let W = 0, H = 0, round = null, step = null, seen = null, ranked = null, big = false;

  const guyOf = (id) => ctx.$(`.tribuna [data-s="${CSS.escape(id)}"] .g`);
  const middle = (el) => { const a = el.getBoundingClientRect(), z = stage.el.getBoundingClientRect(); return { x: a.left + a.width / 2 - z.left, y: a.top + a.height / 2 - z.top }; };

  /** Cu tastatura deschisă, lupa stă lângă indicii; altfel, deasupra lor. */
  const place = () => {
    if (!H) return;
    const side = H < 330, room = H * (side ? 1 : 0.64) - 34, fits = () => list.scrollHeight <= room;
    field.classList.toggle("lateral7", side);
    let px = side ? 17 : 21;
    list.style.maxHeight = `${room}px`;
    do list.style.setProperty("--f7", `${px}px`); while ((px -= 0.5) > 10 && !fits());
    const size = side ? Math.min(H * 0.44, 96) : clamp(H - list.offsetHeight - 50, H * 0.33, W * 0.56);
    field.style.setProperty("--l7", `${size}px`);
    field.style.setProperty("--w", `${side ? Math.min(92, H * 0.42) : size * 0.92}px`);
    if (ranked) lay();
  };
  const clues = (late) => {
    const { clues: all } = stage.state, had = list.childElementCount;
    if (had > all.length) list.innerHTML = "";
    all.slice(list.childElementCount).forEach((text) => list.append(html(`<li class="${late ? "" : "nou7"}">${esc(text).replace(/\S+-\S+/g, "<span>$&</span>")}</li>`)));
    [...list.children].forEach((li, i) => li.classList.toggle("ultim7", i === all.length - 1));
  };
  const show = (n) => {
    const text = String(worth(n));
    lens.style.setProperty("--scazut", (n - 1) / (LAST - 1));
    if (value.textContent === text) return;
    if (value.textContent && !calm) { const old = html(`<b class="tt cazut7">${value.textContent}</b>`); lens.append(old); ctx.after(600, () => old.remove()); replay(value, "scade7"); }
    value.textContent = text;
  };
  const mood = () => {
    const { state } = stage, g = $(".g", own), mine = state.guessed[stage.me];
    if (g) face(g, mine ? "win" : state.tried.includes(stage.me) ? "worry" : state.step === LAST ? "shout" : "happy");
  };

  /** Clasamentul de după rundă: pornește din ordinea veche, apoi fiecare urcă la locul lui. */
  const lay = () => {
    const rows = [...ranked].sort((a, b) => b.shown - a.shown || a.i - b.i), cols = H / rows.length < 24 ? 2 : 1, lines = Math.ceil(rows.length / cols), high = Math.min((H - 40) / lines, 66), top = 22 + (H - 40 - lines * high) / 2;
    rows.forEach((r, i) => { r.el.style.cssText += `;--w:${Math.min(high * 1.25, 80)}px;width:${W / cols}px;height:${high - 4}px;transform:translate(${Math.floor(i / lines) * (W / cols)}px, ${top + (i % lines) * high}px)`; $(".loc7", r.el).textContent = rows.findIndex((x) => x.shown === r.shown) + 1; });
  };
  const rank = (late) => {
    const { state } = stage;
    answer.hidden = true;
    ranking.hidden = false;
    big = false;
    ctx.el.classList.remove("dezvaluit7");
    ctx.el.classList.add("clasat7");
    ranking.innerHTML = "";
    ranked = state.players.filter((p) => p.alive).map((p) => ({ p, gain: worth(state.guessed[p.id]) })).sort((a, b) => b.p.score - b.gain - (a.p.score - a.gain)).map(({ p, gain }, i) => {
      const el = ranking.appendChild(html(`<div class="rand7${p.id === stage.me ? " eu" : ""}" style="--c:${TINT[p.char]}"><b class="tt loc7"></b>${guy3d(p.char, gain ? "win" : "calm", { size: "mid" })}<span>${p.id === stage.me ? "Tu" : esc(p.name)}</span><small>${gain ? `+${gain}` : ""}</small><strong class="tt">${p.score - gain}</strong></div>`));
      return { el, i, gain, to: p.score, shown: p.score - gain };
    });
    lay();
    ctx.after(late ? 0 : 1000, () => {
      for (const r of ranked) { r.shown = r.to; count($("strong", r.el), r.to, 800); if (r.gain) hop($(".g", r.el)); }
      lay();
    });
  };
  const reveal = (late) => {
    const { state } = stage, { art } = stage.infoOf(state.categories[0]), right = Object.keys(state.guessed), first = Math.min(...Object.values(state.guessed));
    ctx.el.classList.remove("cauta7");
    ctx.el.classList.add("dezvaluit7");
    answer.hidden = false;
    answer.innerHTML = `<img src="/img/obj/${art}.webp" alt=""><small>Răspunsul</small><b class="gros">${esc(state.solution)}</b><p>${esc(state.clues.at(-1))}</p><span class="tt">${right.length ? `${esc(stage.list(right.filter((id) => state.guessed[id] === first)))}: ${points(worth(first))}` : "Nu l-a ghicit nimeni"}</span>`;
    fitText($("b", answer), Math.min(64, H * 0.2), 20, () => W - 44);
    big = true;
    if (late) return;
    replay(stage.el, "flash");
    shake(stage.el, true);
    const party = () => { for (const x of [0.05, 0.95]) dust.burst({ x: W * x, y: H * 0.85, n: 44, colors: ["#ff83c8", "#ffd21a", "#fff", "#7a4dff"], speed: [280, 760], angle: [-Math.PI / 2 - (x - 0.5) * 1.1, 0.5], size: [6, 13], gravity: 600, life: [1.4, 2.4], kind: "bit" }); };
    party();
    if (right.length) ctx.after(1100, party);
    for (const id of right) { const g = guyOf(id); if (g) hop(g); }
  };

  return {
    fit(width, height) { [W, H] = [width, height]; place(); if (big) fitText($("b", answer), Math.min(64, H * 0.2), 20, () => W - 44); },
    update(before) {
      const { state } = stage, fresh = round !== state.seq;
      if (fresh) {
        round = state.seq;
        step = seen = ranked = null;
        big = false;
        list.innerHTML = value.textContent = "";
        answer.hidden = ranking.hidden = true;
        ctx.el.classList.remove("dezvaluit7", "clasat7", "cauta7");
        own.innerHTML = guy3d(stage.self().char, "happy", { size: "mid", look: [-0.7, -0.5] });
      }
      if (!state.event) {
        clues(fresh && state.step > 1);
        show(Math.max(1, state.step));
        if (step !== null && step !== state.step) { const g = $(".g", own); if (g) hop(g); replay(lens, "cauta8"); }
        step = state.step;
        place();
      }
      mood();
      // Cine tocmai a ghicit sărbătorește; ceilalți văd doar că a reușit.
      for (const id of Object.keys(state.guessed)) if (before?.seq === state.seq && !before.guessed?.[id]) {
        const g = guyOf(id);
        if (g) { hop(g); dust.burst({ ...middle(g), y: H - 6, n: 20, colors: ["#fff", "#ffd21a", TINT[stage.charOf(id)]], speed: [140, 460], angle: [-Math.PI / 2, 0.8], size: [4, 9], gravity: 520, life: [0.6, 1.2], kind: "bit" }); }
        if (id === stage.me && !state.event) stage.shout("Ai ghicit!", `+${worth(state.guessed[id])}`, 1700, "tau");
      }
      if (!state.event || seen === state.event.at) return;
      seen = state.event.at;
      const since = stage.serverNow() - seen, late = since > STILL;
      if (since > RANKING) return rank(true);
      if (!late) ctx.el.classList.add("cauta7"); // lupa crește până la dezvăluire
      ctx.after(late ? 0 : REVEAL, () => { if (stage.state.event?.at === seen) reveal(late); });
      ctx.after(RANKING - since, () => { if (stage.state.event?.at === seen) rank(); });
    },
    frame(now) { const g = $(".g", own); if (g && !calm && stage.state.phase === "playing") glance(g, clamp(Math.sin(now / 900), -1, 1) * 0.5 - 0.4, -0.5); },
    slip(id) { const g = guyOf(id); if (g && !g.busy) { shake(g); face(g, "worry"); } if (id === stage.me) { const mine = $(".g", own); shake(mine); face(mine, "worry"); } },
  };
}

export const create = (kit) => knockoutUI(kit, {
  color: () => "#ff83c8",
  scene,
  everyone: 1,
  once: true,
  tag: (p, { guessed }) => `<i>${guessed[p.id] ? `+${worth(guessed[p.id])}` : p.score}</i>`,
  look: (p, { guessed, tried }) => (guessed[p.id] ? "win" : tried.includes(p.id) ? "worry" : "happy"),
  turn({ step, guessed, tried, startedAt, limit }, me, t) {
    if (guessed[me]) return { mine: false, hint: "Ai ghicit!" };
    if (!step || !tried.includes(me)) return { mine: step > 0, hint: "Ce este?" };
    return { mine: false, hint: step === LAST ? "Așteaptă ceilalți" : `Indiciu nou în ${Math.max(1, Math.ceil((startedAt + limit - (t?.serverNow() ?? startedAt)) / 1000))}` };
  },
  why: ({ value }) => `Nu e „${value}”`,
  strip: ({ round, settings, solution, guessed, phase }, me) => `<p class="runda4">${phase === "playing" && guessed[me] && solution ? `Răspunsul tău: <b>${esc(solution)}</b>` : `Runda ${round} din ${settings.rounds}`}</p>`,
  score: points,
});
