// Supraviețuire: toți plutesc ținuți de baloane. Cine răspunde sărbătorește, cui i se sparge unul coboară, iar fără baloane se cade din scenă.
import { HEARTS } from "../shared/knockout.js";
import { TINT } from "../art.js";
import { face, guy3d, hop } from "../guy3d.js";
import { many } from "../stats.js";
import { calm, esc, html, replay, shake } from "../ui.js";
import { WITHOUT, heart, knockoutUI } from "./knockout.js";
import { summaryOf } from "./rounds.js";

export const OPTIONS = { without: WITHOUT };
export const summary = summaryOf(OPTIONS);

const STILL = 1200;
const SPREAD = 0.62; // cât se întind baloanele de la mijlocul personajului, în lățimi: cele de la margine rămân în ecran
/** Baloanele, în lățimi de personaj: centrul, vârful și înclinarea; sforile coboară până în mâini. */
const TIED = [[0.25, 0.13, -13], [0.75, 0.13, 13], [0.5, 0, 0]], HAND = [[33, 67, 62], 63], UP = [[9, 91, 91], 73]; // mâinile, când se ține de sfori și când sărbătorește

function scene(stage) {
  const { ctx, field, dust } = stage;
  field.innerHTML = [[8, 62, 40], [58, 30, 52], [30, 8, 30]].map(([x, y, s], i) => `<img class="nor3" src="/img/obj/norisor.webp" alt="" style="left:${x}%;top:${y}%;width:${s}%;--i:${i}">`).join("");
  const seats = new Map();
  let W = 0, H = 0, w = 0, seen = null, panic = null;

  const make = (id) => {
    const p = stage.playerOf(id), c = stage.charOf(id);
    const el = html(`<div class="actor pluteste" style="--c:${TINT[c]};--f:${(seats.size * 0.37) % 1}"><div class="leagan"><svg viewBox="0 0 100 66" aria-hidden="true">${"<path/>".repeat(TIED.length)}</svg>${TIED.map(([x, y, a], i) => `<img class="balon3" src="/img/obj/balon-inima.webp" alt="" style="left:${x * 100}%;top:calc(var(--w)*${y});rotate:${a}deg;--i:${i}">`).join("")}${guy3d(c, "tine", { size: "mid" })}</div><b class="pl"><span>${id === stage.me ? "Tu" : esc(p?.name ?? "")}</span><i class="serie3">${"<u></u>".repeat(HEARTS.run)}</i></b></div>`);
    field.append(el);
    return { id, el, g: el.querySelector(".g"), lives: null, safe: false, balloons: [...el.querySelectorAll(".balon3")], strings: [...el.querySelectorAll("path")] };
  };
  const hold = (s, [xs, y]) => s.strings.forEach((path, i) => path.setAttribute("d", `M${TIED[i][0] * 100} ${TIED[i][1] * 100 + 40}L${xs[i]} ${y}`));
  const show = (s, lives) => { s.balloons.forEach((b, i) => { b.hidden = i >= lives; s.strings[i].style.display = i >= lives ? "none" : ""; }); s.lives = lives; };
  /** Unul până la trei rânduri, cum ies personajele mai mari; cine are mai puține baloane stă mai jos. */
  const layout = () => {
    if (!H) return;
    const ids = [...seats.keys()], n = ids.length;
    if (!n) return;
    const [size, rows] = [1, 2, 3].map((r) => [Math.min((W / Math.ceil(n / r)) * 1.16, (H / r - 24) / 1.58, 210), r]).sort((a, b) => b[0] - a[0])[0], per = Math.ceil(n / rows);
    w = size;
    field.style.setProperty("--w", `${w}px`);
    ids.forEach((id, k) => {
      const s = seats.get(id), r = Math.floor(k / per), inRow = r === rows - 1 ? n - per * r : per, edge = Math.max(W / inRow / 2, w * SPREAD), x = inRow > 1 ? edge + ((W - 2 * edge) * (k % per)) / (inRow - 1) : W / 2, room = H / rows, high = w * 1.4 + 24;
      const y = room * r + (room - high) * 0.32 + (HEARTS.most - Math.max(s.lives, 0)) * w * 0.07 + (k % 2 ? w * 0.05 : 0);
      s.el.style.transform = `translate(${x - w / 2}px, ${y}px)`;
    });
  };
  const middle = (s) => { const a = s.g.getBoundingClientRect(), z = stage.el.getBoundingClientRect(); return { x: a.left + a.width / 2 - z.left, y: a.top + a.height / 2 - z.top }; };
  const pop = (s) => {
    const b = s.balloons[s.lives];
    if (!b) return;
    const a = b.getBoundingClientRect(), z = stage.el.getBoundingClientRect(), x = a.left + a.width / 2 - z.left, y = a.top + a.height * 0.42 - z.top;
    const bits = html(`<img class="crapa" src="/img/obj/cioburi.webp" alt="" style="left:${x}px;top:${y}px;width:${w * 0.75}px">`);
    field.append(bits);
    ctx.after(600, () => bits.remove());
    dust.burst({ x, y, n: 14, colors: ["#f5122a", "#ff5a6e", "#fff"], speed: [90, 330], size: [3, 7], gravity: 520, life: [0.4, 0.9], kind: "foc" });
  };

  function end(event) {
    const late = stage.serverNow() - event.at > STILL, { state } = stage, { lost = [], healed = [], out = [], said = {}, kind } = event;
    for (const [id, word] of Object.entries(said)) { const s = seats.get(id); if (s && !late) stage.ticket(s.el, word, 2100); }
    const wait = late ? 0 : 350;
    for (const id of lost) {
      const s = seats.get(id);
      if (!s || state.tie && kind === "again") { if (s) face(s.g, "tinePanica"); continue; }
      ctx.after(wait, () => {
        const lives = out.includes(id) || kind === "won" ? 0 : stage.playerOf(id)?.lives ?? 0;
        if (s.lives > lives) { show(s, lives); if (!late) { pop(s); replay(s.el, "zdruncina"); } }
        face(s.g, lives ? "tinePanica" : "panica");
        layout();
      });
      if (out.includes(id)) ctx.after(late ? 0 : 1300, () => { s.el.classList.add("cade3"); ctx.after(900, () => { s.el.remove(); seats.delete(id); }); });
    }
    for (const id of healed) {
      const s = seats.get(id);
      if (!s) continue;
      ctx.after(wait + 200, () => {
        show(s, stage.playerOf(id)?.lives ?? HEARTS.most);
        const b = s.balloons[s.lives - 1];
        if (b && !late) { replay(b, "umflat"); hop(s.g); const { x, y } = middle(s); dust.burst({ x, y: y - w * 0.5, n: 16, colors: ["#c6ff1a", "#fff"], speed: [60, 240], size: [4, 8], gravity: 260, life: [0.6, 1.2], kind: "bit" }); }
        layout();
      });
    }
    const mine = lost.includes(stage.me);
    if (kind === "won") {
      ctx.after(wait, () => stage.shout(stage.called(event.id) === "Tu" ? "Ai câștigat" : event.id && stage.called(event.id), "Primul la departajare", 4000));
      const s = seats.get(event.id);
      if (s) { face(s.g, "sede"); hold(s, UP); hop(s.g); }
    } else if (kind === "tie") stage.shout("Toți deodată", "Departajare: primul răspuns bun câștigă", 3200);
    else if (kind === "again") stage.shout("Nimeni", "Altă provocare", 1900);
    else if (out.length) ctx.after(late ? 0 : 1100, () => stage.shout("Cădere liberă", out.includes(stage.me) ? "Ai ieșit din joc" : `${stage.list(out)} ${out.length > 1 ? "ies" : "iese"} din joc`, 2600));
    else if (healed.includes(stage.me)) stage.shout("Un balon nou", "Cinci la rând", 1800);
    else if (mine) ctx.after(wait, () => stage.shout("Poc!", "Ai pierdut un balon", 1900));
    else if (!lost.length) stage.shout("Toți scapă", "", 1300);
  }

  return {
    fit(width, height) { W = width; H = height; layout(); },
    update(before) {
      const { state } = stage, fresh = state.event && seen !== state.event.at, playing = state.phase === "playing";
      for (const id of new Set([...state.alive, ...(fresh ? state.event.out ?? [] : [])])) if (!seats.has(id)) seats.set(id, make(id));
      for (const [id, s] of seats) {
        const p = stage.playerOf(id);
        if (playing && !state.alive.includes(id)) { s.el.remove(); seats.delete(id); continue; }
        if (!p) continue;
        // Cât se arată finalul rundei, baloanele se schimbă în end(), odată cu animația.
        if (s.lives === null) { const e = state.event; show(s, fresh ? Math.min(HEARTS.most, p.lives + Number(e.kind !== "again" && e.lost?.includes(id)) - Number(Boolean(e.healed?.includes(id)))) : p.lives); }
        else if (playing) show(s, p.lives);
        s.el.querySelectorAll("u").forEach((u, i) => u.classList.toggle("plin", i < (p.run || (fresh && state.event.healed?.includes(id) ? HEARTS.run : 0))));
        s.el.classList.toggle("salvat", p.safe);
        s.el.classList.toggle("dus", !p.online);
        if (p.safe && !s.safe && before) { face(s.g, "sede"); hop(s.g); }
        else if (playing && !p.safe && (s.safe || !before || before.seq !== state.seq)) face(s.g, "tine");
        s.safe = p.safe;
        hold(s, p.safe ? UP : HAND);
      }
      layout();
      if (before?.seq !== state.seq) {
        panic = null;
        if (playing && state.round === HEARTS.calm + 1) stage.shout("Moarte subită", "Un singur balon: prima greșeală te scoate din joc", 3000);
      }
      if (fresh) { seen = state.event.at; end(state.event); }
    },
    frame(now) {
      const { state } = stage;
      if (state.phase !== "playing" || now < state.startedAt) return;
      const left = 1 - (now - state.startedAt) / state.limit, mood = left < 0.22 ? "tinePanica" : left < 0.5 ? "tineGrija" : "tine";
      if (panic === mood) return;
      panic = mood;
      for (const s of seats.values()) if (!s.safe) face(s.g, mood);
    },
    slip(id) { const s = seats.get(id); if (s && !calm) shake(s.el.firstChild); },
  };
}

const NEXT = ["Încă cinci la rând și primești un balon", "Încă patru la rând", "Încă trei la rând", "Încă două la rând", "Următorul aduce un balon"];
export const create = (kit) => knockoutUI(kit, {
  color: () => "#ff5fa8",
  scene,
  turn: (state, me) => { const safe = state.players.find((p) => p.id === me)?.safe; return { mine: !safe, hint: safe ? "Ai scăpat" : state.tie ? "Primul câștigă" : "Un răspuns bun" }; },
  strip(state, me) {
    const p = state.players.find((x) => x.id === me);
    if (!p?.alive || state.tie) return "";
    if (state.round > HEARTS.heal) return `<div class="serie plina"><b>${state.round > HEARTS.calm ? "Moarte subită" : "De acum nu mai vin baloane noi"}</b></div>`;
    const full = p.lives >= HEARTS.most;
    return `<div class="serie${full ? " plina" : ""}"><span>${"<i></i>".repeat(p.run).replaceAll("<i>", '<i class="plin">')}${"<i></i>".repeat(HEARTS.run - p.run)}${heart()}</span><b>${full ? (p.run ? `${p.run} la rând` : "Ai toate baloanele") : NEXT[p.run]}</b></div>`;
  },
  score: (n) => (n ? many(n, "o rundă trecută", "runde trecute") : "nicio rundă trecută"),
});
