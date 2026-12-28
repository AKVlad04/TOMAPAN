// Piesele comune ale ecranelor 3D: benzi pe același unghi, logoul, trecerile dintre ecrane și foaia de jos.
import { ICON, LOGO } from "./art.js";
import { $, app, esc, html } from "./ui.js";
import { GAMES, playable } from "./shared/games.js";

const INK = "#0c0c0a", VIOLET = "#7a4dff", BLUE = "#2f6bff", ORANGE = "#ff6a1a", LIME = "#c6ff1a", YELLOW = "#ffd21a", ROSE = "#ff5fa8", GREEN = "#10b892", RED = "#ff3b30", PINK = "#ff83c8";
/** Culoarea și textul de pe ea: alb pe violet și albastru, negru în rest. */
export const on = (color) => `--c:${color};${[VIOLET, BLUE].includes(color) ? "--t:#fff" : ""}`;
const COLOR = { classic: ORANGE, fulger: VIOLET, maraton: GREEN, bomba: RED, telepatie: BLUE, unic: YELLOW, supravietuire: ROSE, lant: ORANGE, alfabet: "#a47bff", licitatie: LIME, ultimul: "#4a93ff", ghiceste: PINK };
export const colorOf = (mode) => on(COLOR[mode]);
/** Aceeași culoare, lizibilă pe negru. */
export const accentOf = (mode) => ({ fulger: "#a88bff", telepatie: "#6f9bff" }[mode] ?? COLOR[mode]);
/** Câmpul pe care iese în față fiecare personaj, folosit peste tot unde apare mare. */
const FIELD = [VIOLET, ROSE, ORANGE, YELLOW, BLUE, GREEN, LIME, ORANGE, LIME, BLUE, YELLOW, VIOLET, PINK, ORANGE, LIME, PINK, GREEN, ROSE];
export const fieldOf = (c) => on(FIELD[c]);

// ---------- piese ----------

export const head = (title, back, extra = "") => `<header class="sus"><button class="inapoi" ${back} aria-label="Înapoi">${ICON.back}</button><h1 class="tt">${title}</h1>${extra}</header>`;
/** Conținutul unui buton din bara de jos. */
export const label = (text, icon) => `<span>${text}${icon ? ICON[icon] : ""}</span>`;
export const SOON = '<i class="curand">În curând</i>';
const FILE = { classic: "classic-2" }; // telefoanele păstrează imaginile pe nume, deci una refăcută are alt nume
const sceneOf = (mode, lazy) => `<img src="/img/scene/${FILE[mode] ?? mode}.webp" alt="" decoding="async"${lazy ? ' loading="lazy"' : ""}>`;
export const playersOf = ({ players: [min, max] }) => `${min}–${max}`;
export const about = (mode) => { const g = GAMES[mode]; return `${playersOf(g)} jucători, ${g.minutes} min`; };
/** Banda unui joc. `sub`: al doilea rând; `soon`: marchează jocurile care încă nu pornesc. */
export const band = (mode, { attr = `data-card="${mode}"`, cls = "", sub = GAMES[mode].short, extra = "", soon = !playable(mode), lazy } = {}) =>
  `<button class="banda ${cls}" type="button" data-band="${mode}" ${attr} style="${colorOf(mode)}"><span class="fata"><span class="txt"><b class="tt">${GAMES[mode].name}</b><small>${sub}</small>${soon ? SOON : ""}</span>${sceneOf(mode, lazy)}${extra}</span></button>`;
export { sceneOf };

/** Logoul din blocuri, pe unghiul benzilor. */
function letters(word, first, colors, shadow) {
  let x = 0;
  const out = [...word].map((ch, i) => {
    const [w, d] = LOGO[ch], at = x;
    x += w + 0.9;
    return `<g transform="translate(${at.toFixed(1)} 0)"><g class="lt" style="--i:${i + first}">${shadow ? `<path transform="translate(${shadow * 0.45} ${shadow})" fill="${INK}" stroke="${INK}" stroke-width="${shadow * 0.9}" stroke-linejoin="round" fill-rule="evenodd" d="${d}"/>` : ""}<path fill="${colors[i % colors.length]}" fill-rule="evenodd" d="${d}"/></g></g>`;
  }).join("");
  return [out, x - 0.9];
}
export function smallLogo() {
  const [out, w] = letters("TOMAPAN", 0, [LIME, "#fff", ORANGE, "#fff", LIME, "#fff", ORANGE], 0);
  return `<svg viewBox="-1 0 ${w + 3} 12" role="img" aria-label="TOMAPAN"><g transform="rotate(-3 ${w / 2} 6) skewX(-7) translate(1.4 0)">${out}</g></svg>`;
}
export function bigLogo() {
  const [a] = letters("TOMA", 0, [LIME, "#fff"], 1.35), [b] = letters("PAN", 4, ["#fff", LIME], 1.35);
  return `<svg viewBox="-2 -1.5 49 29.5" role="img" aria-label="TOMAPAN"><g transform="rotate(-3 22 14) skewX(-7) translate(2.3 0)">${a}<g transform="translate(6.2 14.2)">${b}</g></g></svg>`;
}

/** Un rând de personaje pe o bandă tăiată în culorile lor: în lobby și la prieteni. Fiecare: { html, name, cls, attr, color }. */
export function row(people, lw, gw) {
  const gh = (gw * 5) / 6, mid = (people.length - 1) / 2;
  return `<div class="rand" style="--lw:${lw}px;--gh:${gh}px">${people.map((p, i) => `<button type="button" class="loc ${p.cls ?? ""}" ${p.attr} style="--c:${p.color};--x:${((i - mid) * (lw + 4)).toFixed(1)}"><span class="placa"></span>${p.html}<em>${esc(p.name)}</em></button>`).join("")}</div>`;
}

// ---------- trecerile dintre ecrane ----------

/** Ecranul nou urcă tăiat pe diagonală; la întoarcere, cel vechi coboară. */
export function wipe(old, next, done, backwards) {
  const h = app.clientHeight, d = app.clientWidth * 0.0524, moving = backwards ? old : next;
  moving.style.zIndex = 10;
  const low = `polygon(0 ${h + d}px,100% ${h}px,100% ${h + 2 * d}px,0 ${h + 2 * d}px)`, full = `polygon(0 0,100% ${-d}px,100% ${h + 2 * d}px,0 ${h + 2 * d}px)`;
  const run = moving.animate((backwards ? [full, low] : [low, full]).map((clipPath) => ({ clipPath })), { duration: 250, easing: backwards ? "cubic-bezier(.5,0,.7,.4)" : "cubic-bezier(.2,.8,.3,1)" });
  run.onfinish = run.oncancel = () => { moving.style.zIndex = ""; done(); };
}

/** Banda jocului se întinde până devine coperta prezentării, împreună cu ilustrația ei; înapoi, drumul invers. False dacă nu are de unde porni. */
export function morph(old, next, mode, opening, done) {
  const list = opening ? old : next, card = opening ? next : old, from = $(`[data-band="${mode}"]`, list)?.closest(".banda"), cover = $(".coperta", card);
  const small = from && $("img", from), big = $("img", cover);
  if (!small?.naturalWidth) return false;
  const A = app.getBoundingClientRect(), d = app.clientWidth * 0.0524;
  const rect = (e) => { const r = e.getBoundingClientRect(); return { x: r.left - A.left, y: r.top - A.top, w: r.width, h: r.height }; };
  const spot = (e) => { const r = rect(e); return { cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: e.offsetWidth, h: e.offsetHeight }; };
  const b1 = rect(from), b2 = rect(cover), p1 = spot(small), p2 = spot(big), ratio = small.naturalWidth / small.naturalHeight;
  const shape = (y, h, top) => `polygon(0 ${y + (top ? d : 0)}px,100% ${y}px,100% ${y + h - d}px,0 ${y + h}px)`;
  // Imaginea e „contain”: pornim de la mărimea ei vizibilă, nu de la cea a cutiei.
  const width = (p) => Math.min(p.w, p.h * ratio), w = width(p2), h = w / ratio;
  const spotOf = (p, e) => ({ x: p.cx - w / 2, y: p.cy - h / 2 + (getComputedStyle(e).objectPosition.endsWith("100%") ? (p.h - width(p) / ratio) / 2 : 0) });
  const a = spotOf(p1, small), z = spotOf(p2, big);
  const layer = html(`<div class="morf"><div class="fond" style="background:${COLOR[mode]}"></div><img src="${small.src}" alt="" style="left:0;top:0;width:${w}px;height:${h}px"></div>`);
  app.append(layer);
  const how = { duration: opening ? 340 : 280, easing: "cubic-bezier(.3,.8,.25,1)", fill: "both" }, way = (x) => (opening ? x : x.reverse());
  small.style.visibility = big.style.visibility = "hidden";
  if (opening) { next.style.visibility = "hidden"; setTimeout(() => { next.style.visibility = ""; }, 150); } else old.style.visibility = "hidden";
  layer.lastChild.animate(way([`translate(${a.x}px,${a.y}px) rotate(-3deg) scale(${width(p1) / w})`, `translate(${z.x}px,${z.y}px) rotate(-3deg) scale(1)`]).map((transform) => ({ transform })), how);
  const run = layer.firstChild.animate(way([shape(b1.y, b1.h, true), shape(b2.y - d, b2.h + d, false)]).map((clipPath) => ({ clipPath })), how);
  run.onfinish = run.oncancel = () => { small.style.visibility = big.style.visibility = ""; layer.remove(); done(); };
  return true;
}

// ---------- foaia de jos ----------

const sheet = $("#sheet");
let content = null; // funcția care scrie conținutul; se reface la fiecare schimbare
export const sheetOpen = () => Boolean(content);
export function drawSheet() {
  if (!content) return;
  const str = content(), list = $(".curge", sheet)?.scrollTop;
  if (sheet.drawn === str) return;
  sheet.innerHTML = sheet.drawn = str;
  if (list) $(".curge", sheet).scrollTop = list;
}
export function openSheet(draw, name, cls = "") {
  content = draw;
  sheet.drawn = null;
  sheet.className = cls;
  sheet.setAttribute("aria-label", name);
  drawSheet();
  if (!sheet.open) { sheet.showModal(); sheet.focus(); }
}
export const closeSheet = () => { if (sheet.open) sheet.close(); };
sheet.addEventListener("close", () => { if (!sheet.open) content = null; });
sheet.addEventListener("click", (e) => { if (e.target === sheet || e.target.closest("[data-close]")) closeSheet(); });
export const X = `<button type="button" class="x3" data-close aria-label="Închide">${ICON.close}</button>`;
export const sheetHead = (title) => `<header><h2 class="tt">${title}</h2>${X}</header>`;
