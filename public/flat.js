// Piesele ecranelor încă în desenul plat: partida Clasic și statisticile. Dispar odată cu redesenarea lor (M7.3).
import { ICON } from "./art.js";
import { $, calm, clamp } from "./ui.js";

export const top = (title, back, extra = "") => `<header class="top"><button ${back} aria-label="Înapoi">${ICON.back}</button><h1>${title}</h1>${extra}</header>`;
export const EXIT = `<button class="exit" type="button" aria-label="Ieși din cameră">${ICON.exit}</button>`;
export const mood = (svg, m) => { const c = `guy m-${m}`; if (svg.getAttribute("class") !== c) svg.setAttribute("class", c); };

/** Pagini orizontale cu file: se trec cu degetul sau din file. `onTurn(i)` se cheamă și la prima așezare. */
export function pager(ctx, start, onTurn) {
  const area = ctx.$(".view"), track = ctx.$(".track"), tabs = ctx.$$(".tabs button");
  let at = start;
  const turn = (i, instant) => {
    at = clamp(i, 0, tabs.length - 1);
    if (instant) track.style.transition = "none";
    track.style.transform = `translateX(${-100 * at}%)`;
    if (instant) { void track.offsetWidth; track.style.transition = ""; }
    tabs.forEach((t, k) => t.setAttribute("aria-current", k === at));
    [...track.children].forEach((s, k) => { s.inert = k !== at; });
    onTurn(at);
  };
  turn(start, true);
  let sx = null, sy = 0;
  area.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  area.addEventListener("touchend", (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) turn(at + (dx < 0 ? 1 : -1));
  });
  ctx.on("click", "[data-i]", (b) => turn(Number(b.dataset.i)));
}

/** Fiecare personaj are gestul lui; atins din nou, trece la următorul. */
const GESTURES = [
  { mood: "shout", ms: 620, frames: [{ transform: "none" }, { transform: "scale(1.12,.84)", offset: 0.15 }, { transform: "translateY(-42%) scale(.94,1.1)", offset: 0.45 }, { transform: "scale(1.1,.88)", offset: 0.78 }, { transform: "none" }] },
  { mood: "win", ms: 760, frames: [{ transform: "none" }, { transform: "scale(1.1,.86)", offset: 0.15 }, { transform: "translateY(-30%) rotate(180deg)", offset: 0.5 }, { transform: "translateY(0) rotate(360deg) scale(1.08,.9)", offset: 0.85 }, { transform: "rotate(360deg)" }] },
  { mood: "worry", ms: 700, frames: [0, -13, 12, -9, 7, -3, 0].map((r) => ({ transform: `rotate(${r}deg)` })) },
  { mood: "happy", ms: 720, frames: [{ transform: "none" }, { transform: "scale(1.22,.5)", offset: 0.3 }, { transform: "scale(1.2,.54)", offset: 0.55 }, { transform: "scale(.88,1.18)", offset: 0.75 }, { transform: "none" }] },
  { mood: "shout", ms: 700, frames: [{ transform: "none" }, { transform: "scaleX(-1)", offset: 0.35 }, { transform: "scaleX(-1) translateY(-8%)", offset: 0.6 }, { transform: "none" }] },
  { mood: "win", ms: 860, frames: [0, -22, 0, -15, 0, -7, 0].map((y, i) => ({ transform: `translateY(${y}%) rotate(${i % 4 === 1 ? -7 : i % 4 === 3 ? 7 : 0}deg)` })) },
];
export function greet(ctx, button, char, rest) {
  button.taps = (button.taps ?? -1) + 1;
  const { frames, ms, mood: face } = GESTURES[(char + button.taps) % GESTURES.length], svg = $(".guy", button);
  svg.style.transformOrigin = "50% 100%";
  if (!calm) svg.animate(frames, { duration: ms, easing: "cubic-bezier(.3,0,.3,1)" });
  mood(svg, face);
  clearTimeout(button.calmDown);
  button.calmDown = ctx.after(ms + 250, () => mood(svg, rest));
}
