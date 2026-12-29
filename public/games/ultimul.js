// Ultimul rămas: scaune muzicale. Cine răspunde aleargă și sare pe un scaun; cel rămas în picioare iese, iar odată cu el și un scaun. Finala: scaunul de aur.
import { TINT } from "../art.js";
import { face, guy3d, hop } from "../guy3d.js";
import { many } from "../stats.js";
import { calm, esc, html, replay, shake } from "../ui.js";
import { WITHOUT, knockoutUI } from "./knockout.js";
import { summaryOf } from "./rounds.js";

export const OPTIONS = { without: WITHOUT };
export const summary = summaryOf(OPTIONS);

const STILL = 1200;
// În lățimi de personaj, din randări (design/m9): scaunul, unde e sezutul lui și unde e podeaua.
const CHAIR = { w: 0.627, h: 1.284, seat: 0.597, floor: 0.901 }, FEET = 0.867 * 0.833;

function scene(stage) {
  const { ctx, field, dust } = stage, people = new Map(), chairs = [];
  let W = 0, H = 0, w = 0, scale = 1, seen = null, round = null, intro = false, risen = false, nervous = null;
  field.insertAdjacentHTML("beforebegin", '<div class="reflector" aria-hidden="true"><i></i><b></b></div><div class="scor3" aria-hidden="true"></div>');
  const score = ctx.$(".scor3");

  const make = (id) => {
    const c = stage.charOf(id), el = html(`<div class="actor" style="--c:${TINT[c]}">${guy3d(c, "happy", { size: "mid" })}<b class="pl"><span>${esc(stage.called(id))}</span></b></div>`);
    field.append(el);
    return { id, el, g: el.querySelector(".g"), chair: null, at: null, run: null };
  };
  /** Rândurile de scaune, în spate, și cel de oameni, în față; cum ies cei mai mari. */
  let plan = { rows: 1, per: 1, floors: [0], front: 0 };
  const measure = () => {
    const n = Math.max(1, chairs.length), crowd = Math.max(1, people.size);
    const best = [1, 2].map((rows) => { const per = Math.ceil(n / rows); return { rows, per, w: Math.min((W * 0.97) / per / 0.66, (H - 42) / (rows * 1.12 + 0.52), stage.state.final ? W * 0.5 : 210) }; }).sort((a, b) => b.w - a.w)[0];
    w = best.w;
    scale = Math.min(1, (W * 0.98) / crowd / (w * 0.62));
    const step = w * 1.12, front = H - 42 - Math.max(0, (H - 42 - w * (best.rows * 1.12 + 0.52)) * 0.35);
    plan = { ...best, front, floors: Array.from({ length: best.rows }, (_, r) => front - w * 0.3 - (best.rows - 1 - r) * step) };
    field.style.setProperty("--w", `${w}px`);
  };
  const chairAt = (k) => { const r = Math.floor(k / plan.per), inRow = Math.min(plan.per, chairs.length - r * plan.per), pitch = Math.min(W / inRow, w * 0.95); return { x: W / 2 + ((k % plan.per) - (inRow - 1) / 2) * pitch, y: plan.floors[r] }; };
  const seatAt = (k) => { const c = chairAt(k); return { x: c.x, y: c.y - (CHAIR.floor - CHAIR.seat) * CHAIR.h * w, s: 1 }; };
  const still = (p) => {
    if (p.chair !== null) return seatAt(p.chair);
    const up = [...people.values()].filter((x) => x.chair === null && !x.gone), i = up.indexOf(p), n = up.length;
    // În finală cei doi stau de o parte și de alta a scaunului.
    if (stage.state.final) { const side = [...people.keys()].indexOf(p.id); return { x: W * (side ? 0.82 : 0.18), y: plan.front, s: 1 }; }
    return { x: W / 2 + (i - (n - 1) / 2) * Math.min(W / n, w * 0.72 * Math.max(scale, 0.7)), y: plan.front, s: scale };
  };
  /** Picioarele personajului ajung în punctul (x, y). */
  const css = ({ x, y, s }) => `translate(${x - w / 2}px, ${y - w * FEET}px) scale(${s})`;
  const layout = () => {
    if (!H) return;
    measure();
    chairs.forEach((c, k) => { const { x, y } = chairAt(k); c.style.transform = `translate(${x - (w * CHAIR.w) / 2}px, ${y - w * CHAIR.h * CHAIR.floor}px)`; c.style.zIndex = Math.floor(k / plan.per) * 2; });
    for (const p of people.values()) {
      if (p.gone) continue;
      p.at = still(p);
      p.el.style.zIndex = p.chair === null ? 9 : Math.floor(p.chair / plan.per) * 2 + 1;
      p.el.classList.toggle("asezat", p.chair !== null);
      if (!p.run) p.el.style.transform = css(p.at);
    }
  };
  /** Fuge până la scaun, apoi sare pe el. */
  function sit(p, k) {
    const from = p.at ?? still(p), quick = calm || !H;
    p.chair = k;
    p.g.classList.remove("tremura");
    layout();
    const to = p.at;
    if (quick) return face(p.g, "sedeCalm");
    const foot = { x: to.x, y: to.y + w * 0.36, s: 1 }, ms = 260 + Math.min(320, Math.hypot(foot.x - from.x, foot.y - from.y) * 1.1), jump = 300, all = ms + jump;
    let step = 0;
    const legs = setInterval(() => face(p.g, step++ % 2 ? "fugaA" : "fugaB"), 85);
    face(p.g, "fugaA");
    p.el.style.zIndex = 12;
    const mid = (a, b, q) => ({ x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q, s: a.s + (b.s - a.s) * q });
    const hops = [0, 0.25, 0.5, 0.75, 1].map((q, i) => { const m = mid(from, foot, q); return { transform: css({ ...m, y: m.y - (i % 2 ? w * 0.07 : 0) }), offset: (q * ms) / all }; });
    const arc = [0.35, 0.65].map((q) => { const m = mid(foot, to, q); return { transform: css({ ...m, y: m.y - w * 0.42 * Math.sin(Math.PI * q) }), offset: (ms + q * jump) / all }; });
    p.run = p.el.animate([...hops, ...arc, { transform: css(to), offset: 1 }], { duration: all });
    p.run.onfinish = p.run.oncancel = () => {
      clearInterval(legs);
      p.run = null;
      layout();
      face(p.g, "sede");
      hop(p.g);
      if (chairs[k]) replay(chairs[k], "primit");
      ctx.after(1000, () => face(p.g, "sedeCalm"));
    };
    ctx.cleanup(() => clearInterval(legs));
  }
  const setChairs = (n, gold) => {
    while (chairs.length > n) chairs.pop().remove();
    while (chairs.length < n) { const c = html(`<img class="scaun3" src="/img/obj/scaun${gold ? "-aur" : ""}.webp" alt="">`); field.append(c); chairs.push(c); }
  };
  const drawScore = () => {
    const { state } = stage, ids = [...people.keys()];
    score.innerHTML = state.final && ids.length === 2 ? ids.map((id) => `<b class="gros" style="color:${TINT[stage.charOf(id)]}">${state.players.find((p) => p.id === id)?.wins ?? 0}</b>`).join("") : "";
  };

  function end(event) {
    const late = stage.serverNow() - event.at > STILL, { kind, id, out = [] } = event;
    const sad = [...people.values()].filter((p) => p.chair === null);
    const leaveNow = () => {
      for (const x of out) { const p = people.get(x); if (!p) continue; p.gone = true; p.g.classList.remove("tremura"); p.el.classList.add("cade3"); ctx.after(900, () => { p.el.remove(); people.delete(x); }); }
    };
    if (kind === "tie") {
      for (const p of sad) face(p.g, "panica");
      return stage.shout("Departajare", `Fără scaun: ${stage.list(event.ids)}`, 2900);
    }
    if (kind === "again") { for (const p of sad) face(p.g, "trist"); return stage.shout("Nimeni", "Se repetă, cu altă categorie", 2600); }
    if (kind === "point" || kind === "won") {
      ctx.after(late ? 0 : 750, () => {
        drawScore();
        replay(score, "bum");
        for (const p of sad) face(p.g, "trist");
        const at = seatAt(0);
        dust.burst({ x: at.x, y: at.y - w * 0.4, n: kind === "won" ? 46 : 20, colors: ["#ffd21a", "#fff", "#c6ff1a"], speed: [90, 460], angle: [-Math.PI / 2, 1.2], size: [5, 10], gravity: 420, life: [0.9, 1.9], kind: "bit" });
        stage.shout(id === stage.me ? "Al tău!" : stage.called(id), kind === "won" ? stage.does(id, "câștigă finala", "Ai câștigat finala") : `${stage.state.players.filter((p) => people.has(p.id)).map((p) => p.wins).join("–")} în finală`, kind === "won" ? 3800 : 2500);
      });
      return;
    }
    // A rămas cineva în picioare: întâi dezamăgirea lui, apoi pleacă, ceilalți se ridică și dispare un scaun.
    if (kind === "out") for (const p of sad) { p.g.classList.remove("tremura"); face(p.g, "trist"); }
    ctx.after(late ? 0 : kind === "out" ? 700 : 0, () => stage.shout(kind === "left" ? "A plecat" : "Fără scaun", kind === "left" ? stage.called(id) : stage.does(id, "iese din joc", "Ai ieșit din joc"), 2300));
    ctx.after(late ? 0 : kind === "out" ? 2500 : 600, leaveNow);
    const up = late ? 0 : kind === "out" ? 3300 : 900;
    ctx.after(up, () => {
      if (stage.state.phase !== "outcome") return;
      risen = true;
      for (const p of people.values()) if (!p.gone && p.chair !== null) { p.run?.cancel(); p.chair = null; face(p.g, "happy"); if (!late) hop(p.g); }
      layout();
    });
    ctx.after(up + (late ? 0 : 520), () => {
      if (stage.state.phase !== "outcome" || chairs.length < 2) return;
      const c = chairs.at(-1), { x, y } = chairAt(chairs.length - 1);
      dust.burst({ x, y: y - w * 0.5, n: 16, colors: ["#fff", "#cfe0ff"], speed: [30, 160], size: [8, 18], gravity: -30, life: [0.6, 1.2], kind: "fum" });
      c.classList.add("dispare");
      ctx.after(360, () => { if (chairs.at(-1) === c) { chairs.pop(); c.remove(); layout(); } });
    });
  }

  return {
    fit(width, height) { W = width; H = height; layout(); },
    update(before) {
      const { state } = stage, ids = [...state.standing, ...state.seated.map((s) => s.id)], fresh = state.event && seen !== state.event.at;
      if (round !== state.seq) {
        round = state.seq;
        nervous = null;
        risen = false;
        for (const [id, p] of people) if (!ids.includes(id)) { p.run?.cancel(); p.el.remove(); people.delete(id); }
        // Ordinea camerei, aceeași pe toate telefoanele.
        for (const { id } of state.players) if (ids.includes(id) && !people.has(id)) people.set(id, make(id));
        setChairs(people.size - 1, state.final);
        for (const p of people.values()) { if (!state.seated.some((s) => s.id === p.id)) { p.chair = null; } face(p.g, p.chair === null ? "happy" : "sedeCalm"); }
        drawScore();
        layout();
        if (state.final && !intro && state.phase === "playing") { intro = true; if (state.players.every((p) => !p.wins)) stage.shout("Finala", "Primul la două confruntări", 2300); }
      }
      state.seated.forEach(({ id, name }) => {
        const p = people.get(id);
        if (!p || p.chair !== null || risen) return;
        // Primul scaun liber, de la stânga: la fel pe toate telefoanele, fiindcă serverul dă ordinea.
        const busy = new Set([...people.values()].map((x) => x.chair)), k = chairs.findIndex((_, i) => !busy.has(i));
        if (k < 0) return;
        if (before) { stage.ticket(p.el, name, 2200); sit(p, k); } else { p.chair = k; face(p.g, "sedeCalm"); layout(); }
      });
      for (const p of people.values()) p.el.classList.toggle("dus", stage.playerOf(p.id)?.online === false);
      if (fresh) { seen = state.event.at; end(state.event); }
    },
    frame(now) {
      const { state } = stage;
      if (state.phase !== "playing" || now < state.startedAt) return;
      const free = chairs.length - state.seated.length, left = state.limit - (now - state.startedAt), k = left < 4000 ? 2 : left < 8000 || (free === 1 && state.seated.length) ? 1 : 0;
      if (nervous === k) return;
      nervous = k;
      for (const p of people.values()) if (p.chair === null && !p.run) { face(p.g, ["happy", "worry", "panica"][k]); p.g.classList.toggle("tremura", k === 2); }
    },
    slip(id) { const p = people.get(id); if (p && p.chair === null) { shake(p.el.firstChild); face(p.g, "mad", 600); } },
  };
}

export const create = (kit) => knockoutUI(kit, {
  color: ({ final }) => (final ? "#1b1440" : "#4a93ff"),
  scene,
  turn: ({ standing, final }, me) => ({ mine: standing.includes(me), hint: standing.includes(me) ? (final ? "Primul ia scaunul" : "Un răspuns nou") : "Ai prins scaun" }),
  strip: ({ used }, me, t) => (used.length ? `<ul class="spuse">${[...used].reverse().map((u) => `<li><i style="--c:${TINT[t.charOf(u.by)]}">${esc(t.called(u.by))}</i>${esc(u.name)}</li>`).join("")}</ul>` : ""),
  score: (n) => (n ? many(n, "un scaun prins", "scaune prinse") : "niciun scaun prins"),
});
