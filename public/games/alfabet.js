// Cucerește alfabetul: tabla de cuburi. Un cub cucerit se rotește și ia culoarea și chipul celui care l-a luat; la final, cuburile zboară la stăpânii lor.
import { TINT } from "../art.js";
import { CONQUEST } from "../shared/knockout.js";
import { guy3d, face, hop } from "../guy3d.js";
import { many } from "../stats.js";
import { calm, count, esc, html, replay, shake } from "../ui.js";
import { knockoutUI, withoutOf } from "./knockout.js";
import { GAMES } from "../shared/games.js";
import { RULE, summaryOf } from "./rounds.js";

export const OPTIONS = { without: withoutOf(GAMES.alfabet.settings.without.options), rounds: RULE.rounds };
export const summary = summaryOf(OPTIONS);

const STILL = 1500;
const letters = (n) => many(n, "o literă", "litere");
const points = (n) => many(n, "un punct", "puncte");

function scene(stage) {
  const { ctx, field, dust } = stage, cubes = new Map(), rows = new Map();
  const info = html('<p class="afla6" hidden></p>');
  let W = 0, H = 0, round = null, seen = null, given = false;
  field.append(info);

  const over = () => stage.state.phase === "outcome";
  const at = (el) => { const a = el.getBoundingClientRect(), z = stage.el.getBoundingClientRect(); return { x: a.left + a.width / 2 - z.left, y: a.top + a.height / 2 - z.top }; };
  const guyOf = (id) => ctx.$(`.tribuna [data-s="${CSS.escape(id)}"] .g`);

  const build = () => {
    for (const c of cubes.values()) c.el.remove();
    for (const r of rows.values()) r.remove();
    cubes.clear();
    rows.clear();
    given = false;
    ctx.el.classList.remove("impart6");
    for (const l of stage.state.board) {
      const el = html(`<button type="button" class="cub6" data-l="${l}" aria-label="${l}, liberă"><i class="corp6"></i><b>${l}</b></button>`);
      field.append(el);
      cubes.set(l, { el, by: null });
    }
  };
  /** Cuburile luate: chipul, nu doar culoarea, spune ale cui sunt. */
  const paint = (late) => {
    for (const [l, c] of cubes) {
      const o = stage.state.owners[l];
      if (!o || c.by) continue;
      c.by = o.by;
      const char = stage.charOf(o.by);
      c.el.style.setProperty("--c", TINT[char]);
      c.el.classList.add("luat6");
      c.el.classList.toggle("meu6", o.by === stage.me);
      c.el.setAttribute("aria-label", `${l}: ${o.name}, ${stage.called(o.by)}`);
      c.el.append(html(`<span class="chip6">${guy3d(char, late ? "happy" : "win", { size: "mid" })}</span>`), html(`<em>${esc(o.name)}</em>`));
      if (late) continue;
      replay(c.el, "nou6");
      dust.burst({ ...at(c.el), n: 16, colors: ["#fff", TINT[char]], speed: [90, 340], size: [3, 7], gravity: 380, life: [0.4, 0.9], kind: "foc" });
      const g = guyOf(o.by);
      if (g && !g.busy) { hop(g); face(g, "win", 1100); }
      ctx.after(1200, () => { const own = c.el.querySelector(".g"); if (own) face(own, "happy"); });
    }
  };
  /** Cele mai mari cuburi care încap; literele stau în ordine. */
  const grid = () => {
    const n = cubes.size;
    if (!H || !n) return;
    const top = 26, room = H - top - 14, [size, cols] = Array.from({ length: n }, (_, i) => [Math.min((W - 14) / (i + 1), room / Math.ceil(n / (i + 1)) / 1.08, 118), i + 1]).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0], lines = Math.ceil(n / cols), high = size * 1.08;
    field.style.setProperty("--k6", `${size}px`);
    [...cubes.values()].forEach(({ el }, i) => {
      const r = Math.floor(i / cols), inRow = r === lines - 1 ? n - cols * r : cols;
      el.style.transform = `translate(${W / 2 + (i % cols - inRow / 2) * size}px, ${top + (room - lines * high) / 2 + r * high}px)`;
    });
  };
  /** Finalul rundei: câte un rând de jucător, cu literele lui. */
  const share = () => {
    const { state } = stage, size = parseFloat(field.style.getPropertyValue("--k6")), mine = (id) => [...cubes].filter(([, c]) => c.by === id), list = state.players.filter((p) => p.alive || mine(p.id).length).sort((a, b) => b.letters - a.letters || b.score - a.score);
    const cols = H / list.length < 24 ? 2 : 1, lines = Math.ceil(list.length / cols), high = Math.min((H - 40) / lines, 92), wide = W / cols, guy = Math.min(high * 1.1, 92), small = high < 40, tail = small ? 96 : 68, head = guy + (small ? 66 : 4), top = 24 + (H - 40 - lines * high) / 2;
    list.forEach((p, i) => {
      const x = Math.floor(i / lines) * wide, y = top + (i % lines) * high, own = mine(p.id), room = wide - head - tail - 10;
      let r = rows.get(p.id);
      if (!r) {
        r = html(`<div class="rand6" style="--c:${TINT[p.char]};--i:${i}">${guy3d(p.char, own.length ? "happy" : "calm", { size: "mid" })}<span>${p.id === stage.me ? "Tu" : esc(p.name)}</span><b><i>${p.score - own.length * CONQUEST.points}</i><small>${own.length ? `+${own.length * CONQUEST.points}` : "0"}</small></b></div>`);
        field.append(r);
        rows.set(p.id, r);
      }
      r.classList.toggle("mic6", small); // pe rânduri înguste numele stă lângă chip, nu peste el
      r.style.cssText += `;left:${x}px;top:${y}px;width:${wide}px;height:${high - 4}px;--w:${guy}px`;
      const lots = Math.max(1, own.length), step = Math.min(room / lots, high * 0.78), k = Math.min(high * 0.78, step * 1.25) / size;
      own.forEach(([, c], j) => {
        c.el.style.transitionDelay = given ? "0s" : `${i * 0.16 + j * 0.05}s`;
        c.el.style.transform = `translate(${x + head + j * step}px, ${y + (high - 4 - size * k) / 2}px) scale(${k})`;
      });
    });
    for (const c of cubes.values()) c.el.classList.toggle("liber6", !c.by);
  };
  const give = (late) => {
    share();
    given = true;
    ctx.el.classList.add("impart6");
    const top = Math.max(...stage.state.players.map((p) => p.letters));
    ctx.after(late ? 0 : 1100, () => {
      for (const [id, r] of rows) {
        const p = stage.playerOf(id);
        if (!p) continue;
        const [total] = r.querySelectorAll("b i");
        count(total, p.score, 700);
        if (p.letters && p.letters === top) { face(r.querySelector(".g"), "waveA"); hop(r.querySelector(".g")); }
      }
      if (!late && top) for (const x of [0.06, 0.94]) dust.burst({ x: W * x, y: H * 0.85, n: 34, colors: ["#fff", "#ffd21a", "#c6ff1a", "#a47bff"], speed: [240, 640], angle: [-Math.PI / 2 - (x - 0.5) * 1.1, 0.5], size: [6, 12], gravity: 600, life: [1.3, 2.3], kind: "bit" });
    });
  };

  let hush = 0;
  ctx.on("click", ".cub6", (b) => {
    const o = stage.state.owners[b.dataset.l];
    info.textContent = o ? `${b.dataset.l}: ${o.name}, ${stage.called(o.by)}` : `${b.dataset.l} e liberă`;
    info.hidden = false;
    clearTimeout(hush);
    hush = ctx.after(1900, () => { info.hidden = true; });
  });

  return {
    fit(width, height) { [W, H] = [width, height]; if (given) share(); else grid(); },
    update() {
      const { state } = stage, fresh = round !== state.seq;
      if (fresh) { round = state.seq; seen = null; build(); grid(); }
      paint(fresh);
      if (!state.event || seen === state.event.at) return;
      seen = state.event.at;
      const late = stage.serverNow() - state.event.at > STILL, all = Object.keys(state.owners).length === state.board.length;
      if (late) return give(true);
      stage.shout(all ? "Tabla e plină!" : "Timpul a expirat", `${letters(Object.keys(state.owners).length)} din ${state.board.length}`, 1700, "tau");
      ctx.after(1750, () => { if (over()) give(); });
    },
    slip(id) { const g = guyOf(id); if (g && !g.busy) { shake(g); face(g, "worry", 700); } },
  };
}

export const create = (kit) => knockoutUI(kit, {
  color: () => "#a47bff",
  scene,
  everyone: 1,
  fast: true,
  order: (a, b) => b.letters - a.letters || b.score - a.score,
  tag: (p) => `<i>${p.letters}</i>`,
  turn: ({ phase }) => ({ mine: phase === "playing", hint: "Un răspuns" }),
  why: ({ why, letter, value, by }, t) => (why === "off" ? `${letter} nu e pe tablă` : why === "taken" ? (by === t.me ? `${letter} e deja a ta` : `${letter} e luată de ${t.called(by)}`) : undefined),
  strip: ({ used, phase, round, settings }, me, t) => (used.length && phase === "playing" ? `<ul class="spuse lunga">${[...used].reverse().map((u) => `<li style="--c:${TINT[t.charOf(u.by)]}"><i>${esc(t.called(u.by))}</i>${esc(u.name)}</li>`).join("")}</ul>` : `<p class="runda4">Runda ${round} din ${settings.rounds}</p>`),
  score: (n) => `${letters(n / CONQUEST.points)}, ${points(n)}`,
});
