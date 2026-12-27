// Prezentarea animată a unei categorii: port al referinței aprobate design/m5.1/reference/TOMAPAN_Reveal.html.
// Fiecare cadru depinde doar de timp, deci toate telefoanele și orice refresh ajung la aceeași imagine.
import { BODY, BOLT, CROWN_PATH, LOGO, PATH, TINT } from "./art.js";
import { REVEAL } from "./shared/rules.js";

const W = 390, ink = "#10100e", paper = "#fafaf4", lime = "#c6ff1a", orange = "#ff6a1a", gold = "#ffd21a", gray = "#b3b3a8";
const TOP = 149; // unde începe tabelul
const FOOT = 70;
const EM = 100;
// Instanțele de Archivo folosite de referință; familiile sunt definite în styles.css.
const FONT = { A: `860 ${EM}px ArchivoWide, sans-serif`, B: `680 ${EM}px Archivo, sans-serif`, C: `870 ${EM}px Archivo, sans-serif` };

let g = null;
let layouts = new Map();
export const fontsReady = Promise.all(Object.values(FONT).map((f) => document.fonts.load(f, "Aăș"))).catch(() => {}).then(() => { layouts = new Map(); });

const clamp = (v) => Math.min(1, Math.max(0, v)), mix = (a, b, t) => a + (b - a) * t;
const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); }, pop = (x) => { x = clamp(x) - 1; return 1 + 2.35 * x * x * x + 1.35 * x * x; };
const curve = (a, b, t) => ease((t - a) / (b - a));
const paths = new Map();
const path = (d) => { if (!paths.has(d)) paths.set(d, new Path2D(d)); return paths.get(d); };
const rect = (x, y, w, h, fill) => { g.fillStyle = fill; g.fillRect(x, y, w, h); };
const disc = (x, y, r, fill) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); };
const space = (x, y, s, r = 0) => { g.save(); g.translate(x, y); g.rotate(r); g.scale(s, s); };
const alpha = (a) => { g.save(); g.globalAlpha *= clamp(a); };
const end = () => g.restore();
function polygon(c, color) { g.fillStyle = color; g.beginPath(); for (let i = 0; i < c.length; i += 2) g.lineTo(c[i], c[i + 1]); g.closePath(); g.fill(); }
const band = (x, y, w, h, cut, col) => polygon([x - w / 2 + cut, y - h / 2, x + w / 2, y - h / 2, x + w / 2 - cut, y + h / 2, x - w / 2, y + h / 2], col);

const segments = new Intl.Segmenter("ro");
/** Literele și lățimile lor; textul se desenează literă cu literă, ca spațierea să fie identică în toate browserele. */
function layout(str, f) {
  const key = f + str;
  if (!layouts.has(key)) {
    g.font = FONT[f];
    layouts.set(key, [...segments.segment(str)].map(({ segment }) => [segment, g.measureText(segment).width]));
  }
  return layouts.get(key);
}
function text(value, x, y, sz, col, f = "A", max = 380, anchor = 0.5, spacing = 0) {
  if (sz <= 0) return;
  spacing *= EM / 1000;
  let str = String(value), arr = layout(str, f);
  const total = () => arr.reduce((s, v) => s + v[1] + spacing, 0) - spacing;
  // Un răspuns foarte lung se scurtează, ca să nu devină ilizibil.
  if (total() * sz * 0.6 > max * EM) {
    let room = (max * EM) / (sz * 0.6), n = 0;
    while (n < arr.length && (room -= arr[n][1] + spacing) > 70) n++;
    str = `${arr.slice(0, n).map((v) => v[0]).join("").trim()}…`;
    arr = layout(str, f);
  }
  const width = total(), scale = Math.min(sz / EM, max / Math.max(1, width));
  g.save(); g.translate(x - anchor * width * scale, y + EM * 0.346 * scale); g.scale(scale, scale); g.fillStyle = col; g.font = FONT[f];
  let dx = 0;
  for (const [c, w] of arr) { if (c !== " ") g.fillText(c, dx, 0); dx += w + spacing; }
  end();
}
function icon(id, x, y, sz, color) { space(x - sz / 2, y - sz / 2, sz / 24); g.fillStyle = color; g.fill(path(PATH[id]), "evenodd"); end(); }

const MOUTH = { 1: "M-13 -3Q0 12 13 -3", 0: "M-10 0H10", "-1": "M-14 3q5 -8 9.3 0t9.3 0 9.3 0 9.3 0", 4: "M-12 4Q-5 -6 1 1T13 -4" };
const HEAD = [8, 3, 15, 6, 4, 2, 5, 6, 34, 18]; // vârful capului fiecărui personaj, pentru coroană
/** smile: −1 trist, 0 neutru, 1 zâmbet, 2 victorie, 3 mirat, 4 confuz. */
function avatar(id, x, y, size, smile = 1, blink = 0, rot = 0, crown = 0) {
  if (size <= 0) return;
  const [body, eyes, [mx, my]] = BODY[id];
  space(x, y, size / 100, rot); g.translate(-50, -50); g.fillStyle = TINT[id]; g.fill(path(body));
  const dark = id === 2 ? paper : ink, light = id === 2 ? ink : paper;
  eyes.forEach(([cx, cy, r], i) => {
    const big = smile === 3 ? 1.15 : smile === 4 && i % 2 ? 0.74 : 1;
    space(cx, cy, big); g.scale(1, 1 - 0.94 * blink); disc(0, 0, r, light);
    disc(smile === 4 ? r * 0.3 : 0, smile === 4 ? -r * 0.32 : 1, r * 0.56, dark); end();
  });
  space(mx, my, 1); g.lineWidth = 5.5; g.strokeStyle = ink; g.lineCap = "round"; g.fillStyle = ink;
  if (smile === 2) g.fill(path("M-15 -5H15Q13 13 0 13T-15 -5Z"));
  else if (smile === 3) g.fill(path("M-9 0a9 10 0 1 0 18 0 9 10 0 1 0-18 0z"));
  else g.stroke(path(MOUTH[smile]));
  end();
  if (crown > 0) {
    g.translate(50, HEAD[id] + 5 - 130 * (1 - pop(crown))); g.rotate(-0.12 - (1 - crown) * 0.8); g.translate(-30, -34);
    g.fillStyle = gold; g.fill(path(CROWN_PATH)); rect(10, 26, 40, 3.5, ink);
  }
  end();
}
function watch(x, y, sz, col) { space(x, y, sz / 20); g.lineWidth = 2; g.strokeStyle = col; g.lineCap = "round"; g.beginPath(); g.arc(0, 1, 7.1, 0, Math.PI * 2); g.stroke(); g.stroke(path("M-2 -9 H2 M0 -9V-7 M0 -3 V1 L3 2 M6 -5 L8 -7")); end(); }
function bolt(x, y, sz, turn = 0) { if (sz <= 0) return; space(x, y, sz / 24, turn); disc(0, 0, 13, gold); g.translate(-12, -12); g.fillStyle = ink; g.fill(path(BOLT)); end(); }
function badge(str, x, y, sz, bg, turn = 0) { if (sz <= 0) return; space(x, y, sz / 24, turn); disc(0, 0, 12, bg); text(str, 0, 0, 19, ink, "A"); end(); }
function logoAt(x, y, w) { space(x, y, w / 78); g.transform(1, 0, -0.12, 1, 0, 0); [..."TOMAPAN"].forEach((c, j) => { g.fillStyle = [lime, paper, orange, paper, lime, paper, orange][j]; g.fill(path(LOGO[c][1]), "evenodd"); g.translate(LOGO[c][0] + 0.9, 0); }); end(); }
function burst(x, y, s, col, phase) {
  if (s <= 0) return;
  space(x, y, s);
  for (let i = 0; i < 14; i++) { g.rotate(Math.PI / 7); if (i === 5 || i === 6 || i === 7) continue; const d = 57 + (i % 3) * 6 + phase * 6; polygon([-2.5, -d, 2.5, -d, 1, -d - 11 - (i % 3) * 5, -1, -d - 11 - (i % 3) * 5], i % 3 ? col : paper); }
  end();
}
const chance = (i) => { const v = Math.sin(i * 127.1) * 43758.5; return v - Math.floor(v); };
/** Confetti pentru răspunsul exclusiv; `k` merge de la 0 la 1. */
function confetti(x, y, s, k, tint) {
  if (k <= 0 || k >= 1) return;
  for (let i = 0; i < 34; i++) {
    const a = -Math.PI / 2 + (chance(i) - 0.5) * 3.6, v = 90 + chance(i + 40) * 150;
    space(x + Math.cos(a) * v * s * (1 - (1 - k) ** 2), y + Math.sin(a) * v * s * (1 - (1 - k) ** 2) + 170 * s * k * k, s, i + k * (6 + 8 * chance(i + 80)));
    alpha((1 - k) * 3); g.scale(1, Math.cos(k * 9 + i)); rect(-4, -6, 8, 12, [lime, orange, paper, gold, tint][i % 5]); end(); end();
  }
}

/** Marginile verticale pentru un ecran de înălțimea H; la 758, ca în referință, factorul e 1. */
function frame(H, n) {
  const foot = H - FOOT, fit = Math.min(1.12, Math.max(0.45, (foot - TOP) / 539));
  const len = (n > 5 ? 39 : 56) * fit;
  // Rânduri prea scunde pentru două linii: numele și răspunsul stau unul lângă altul.
  return { foot, fit, len, slim: len < 35, full: Math.min(75, (456 * fit) / n), sc: (n > 5 ? 0.72 : 1) * Math.min(1, fit) };
}
/** Unde stau rândurile tabelului încheiat, pentru zonele atinse cu degetul. */
export function table(H, n) { return { top: TOP, row: frame(H, n).full }; }

function chrome(v, H) {
  polygon([0, -60, 68, -60, 68, 0, 56, 56, 0, 56], lime); text(v.letter, 31, 28, 36, ink);
  text(v.round, 79, 28, 14, paper, "C", 118, 0); logoAt(224, 20, 100);
  for (let k = 0; k < v.count; k++) band(29 + 55 * k, 62, 52, 4, 1, v.i >= k ? lime : "#383833");
  rect(16, H - FOOT, 358, 1, "#393936");
}
function title(v, H, t, leave) {
  const k = curve(0.77, 1.32, t), p = pop((t - 0.015) / 0.32), ty = mix((H * 367) / 758, 109, k), no = `0${v.i + 1}`, all = `0${v.count}`;
  alpha((1 - leave) * curve(0, 0.15, t));
  if (k < 1) {
    alpha((1 - k) * 0.75); space(195, ty, p, (-0.045 + t * 0.005) * (1 - k)); g.beginPath(); g.rect(-195, -240, 390, 480); g.clip();
    for (let i = 0; i < 28; i++) { g.rotate(Math.PI / 14); polygon([-2, -52, 2, -52, 13, -217, -13, -217], "#1b1b18"); } end(); end();
    alpha(1 - k); text(`CATEGORIE   ${no}   /   ${all}`, 195, ty + 100, 12, gray, "C", 290, 0.5, 90); end();
  }
  space(mix(195, 38, k), mix(ty - 87, ty, k), mix(1, 0.49, k) * p, -0.12 * (1 - k)); band(0, 0, 69, 55, 11, lime); icon(v.cat, 0, 0, 33, ink); end();
  space(mix(195, 60, k), ty, p, -0.045 * (1 - k)); text(v.title, 0, 0, mix(86, 28, k), paper, "A", mix(345, 193, k), 0.5 * (1 - k), -28); end();
  alpha(k); text(`${no} / ${all}`, 368, 109, 14, lime, "C", 95, 1); rect(17, 145, 356, 1, "#383835"); end();
  end();
}

const unsure = (r) => r.status === "unknown" && r.voted == null;
const smileOf = (r) => (r.status === "empty" ? -1 : unsure(r) ? 4 : !r.pts ? -1 : r.pts >= 10 ? 2 : 1);

/**
 * v: { i, count, cat, title, next, letter, round, rows, me, hint, bump }. Un rând: { id, char, name, answer, key, ms, pts, status, voted }.
 * bump: { from: { jucător: puncte }, k } cât timp punctele se schimbă după un vot. `leave` 0–1: categoria iese din scenă.
 */
export function drawReveal(target, v, t, H, leave = 0) {
  g = target;
  const { rows } = v, n = rows.length, { intro, single } = REVEAL, final = intro + n * single, { foot, fit, len, slim, full, sc } = frame(H, n);
  rect(0, -60, W, H + 160, ink); chrome(v, H);
  if (t < 0) return;
  const finish = curve(final, final + REVEAL.finish, t);
  g.save(); g.beginPath(); g.rect(0, 67, W, H - 67); g.clip(); g.translate(0, -leave * 18); title(v, H, t, leave);
  alpha(1 - leave);

  // Răspuns repetat: cel de pe scenă și toate cele identice din tabel reacționează în același timp.
  const now = Math.floor((t - intro) / single), stage = rows[now], jn = (t - intro) / single - now;
  const echo = stage?.key && rows.slice(0, now).some((r) => r.key === stage.key) ? curve(0.2, 0.3, jn) * (1 - curve(0.58, 0.7, jn)) : 0;
  const points = (r) => (v.bump ? Math.round(mix(v.bump.from[r.id] ?? r.pts, r.pts, ease(v.bump.k))) : r.pts);
  let num = 0;

  for (let i = 0; i < n; i++) {
    const r = rows[i], u = (t - intro) / single - i;
    if (u < 0) break;
    const j = clamp(u), appear = curve(0, 0.12, j), introPop = pop(j / 0.18), dock = curve(0.655, 1, j), out = 1 - dock, ptsIn = curve(0.21, 0.32, j), bg = curve(0.73, 0.98, j);
    const hh = mix(len, full, finish), yy = TOP + hh * (i + 0.5), endY = TOP + len * i;
    const center = Math.max(TOP + 248 * fit, endY + (n > 5 ? 118 : 140) * Math.min(1, fit)), roomy = clamp((hh - 39) / 17);
    if (j >= 0.84) num++;
    const muted = r.status === "empty", doubt = unsure(r), col = doubt ? orange : TINT[r.char], solo = r.pts === 20;
    const same = echo && r.key === stage.key ? echo : 0, hop = same * Math.abs(Math.sin(jn * 22));
    const changed = v.bump && v.bump.from[r.id] !== r.pts ? Math.sin(Math.PI * clamp(v.bump.k)) : 0, pts = points(r);

    if (bg > 0) {
      alpha(bg); rect(0, yy - hh / 2 + 1, W, hh - 2, r.id === v.me ? "#29231c" : "#1c1c19");
      if (same && i < now) { alpha(same); polygon([57, yy - hh / 2 + 1, W, yy - hh / 2 + 1, W, yy + hh / 2 - 1, 50, yy + hh / 2 - 1], paper); end(); }
      if (changed) { alpha(changed * 0.35); rect(0, yy - hh / 2 + 1, W, hh - 2, paper); end(); }
      if (r.id === v.me) polygon([0, yy - hh / 2, 6, yy - hh / 2, 3, yy + hh / 2, 0, yy + hh / 2], orange);
      polygon([336, yy - hh / 2 + 1, 390, yy - hh / 2 + 1, 390, yy + hh / 2 - 1, 326, yy + hh / 2 - 1], doubt ? orange : pts >= 20 ? gold : pts > 5 ? lime : pts ? "#373733" : "#232320");
      end();
    }

    alpha(appear);
    const cx = 195, cy = center - 85 * sc;
    if (out > 0.001) {
      alpha(1 - dock); const b = curve(0.05, 0.2, j) * (1 - curve(0.38, 0.6, j));
      alpha(b * 0.86); burst(cx, center - 84 * sc, sc * (solo ? 1.12 : 0.94), solo ? gold : col, j); end();
      if (solo) confetti(cx, cy, sc, (j - 0.33) / 0.42, TINT[r.char]);
      space(mix(cx, 151, dock), mix(center + 36 * sc, yy + 8, dock), mix(sc, 0.77, dock) * (1 + 0.05 * hop), -0.036 * out);
      const sw = 315 * introPop;
      alpha(1 - curve(0.68, 0.94, j)); band(0, 4, sw, 58 * introPop, 13, same ? ink : TINT[r.char]); band(0, 0, sw, 58 * introPop, 13, muted ? "#333330" : doubt ? orange : paper); end(); end(); end();
    }

    const jump = (solo ? Math.abs(Math.sin(curve(0.3, 0.62, j) * Math.PI * 2)) * 16 * sc : 0) + hop * mix(10 * sc, hh * 0.12, dock);
    const bob = Math.sin(j * 6.28) * 2 * sc - jump, size = mix(89 * sc * introPop, Math.min(42, hh * 0.68), dock);
    const ax = mix(cx, 33, dock), ay = mix(cy + bob, yy + (solo ? 3 * dock : 0) - jump * dock, dock);
    const wobble = doubt ? Math.sin(j * 25) * 0.09 * out : 0;
    avatar(r.char, ax, ay, solo ? mix(size, size * 0.88, dock) : size, same > 0.35 ? 3 : muted ? -1 : j < 0.23 ? 0 : smileOf(r), Math.max(0, 1 - Math.abs(j - 0.48) / 0.048), out * (-0.09 + 0.13 * appear) + wobble, solo ? clamp((j - 0.26) / 0.16) : 0);

    const mark = pop((j - 0.2) / 0.16) * (j > 0.2 ? 1 : 0);
    if (doubt) {
      badge("?", ax + size * mix(0.52, -0.46, dock), ay - size * 0.42, mix(30 * sc, 15, dock) * mark, orange, Math.sin(j * 20) * 0.3 * out + 0.12);
      if (out > 0.3) for (const side of [-1, 1]) { alpha((out - 0.3) * mark); text("?", cx + side * (88 + 6 * Math.sin(j * 14 + side)) * sc, cy + (side * 14 - 8 * j) * sc, (side < 0 ? 38 : 26) * sc, orange); end(); }
    }
    if (same) badge("=", ax - size * 0.48, ay - size * 0.4, mix(30 * sc, 17, dock) * same, i < now ? lime : paper);

    const flash = same > 0.5 && i < now;
    space(mix(cx, slim ? 58 : 61, dock), mix(center - sc * 15, yy - (slim ? 0 : mix(8, 10, roomy)), dock), 1);
    text(r.name, 0, 0, mix(22 * sc, mix(12, 14, roomy), dock), flash ? ink : TINT[r.char], "C", mix(220, slim ? 70 : 120, dock), 0.5 * out); end();
    if (!muted) {
      const tx = mix(155, 284, dock), ty = mix(center + 96 * sc, yy, dock), when = `${(r.ms / 1000).toFixed(1).replace(".", ",")} s`;
      alpha(ptsIn);
      if (i) { alpha(1 - dock); watch(tx - 37 * sc, ty, 16 * sc, gray); end(); }
      else bolt(mix(155 - 42 * sc, 252, dock), ty, mix(27 * sc, 15, dock) * pop((j - 0.24) / 0.2) * (j > 0.24 ? 1 : 0), Math.sin(j * 18) * 0.2 * out);
      text(when, tx, ty, mix(16 * sc, 13, dock), flash ? ink : dock > 0.8 ? gray : paper, "B", mix(67, 48, dock)); end();
    }
    space(mix(cx, slim ? 136 : 61, dock) + Math.sin(Math.PI * dock) * 25, mix(center + 36 * sc, yy + (slim ? 0 : mix(8, 11, roomy)), dock), 1 + 0.05 * hop * out, -0.036 * out);
    text(r.answer || "Fără răspuns", 0, 0, mix((muted ? 23 : 33) * sc, mix(16, 19, roomy), dock), flash ? ink : dock > 0.33 ? (muted ? gray : doubt ? orange : paper) : muted ? paper : ink, "A", mix(274 * sc, slim ? 106 : 176, dock), 0.5 * out, -23); end();

    alpha(ptsIn);
    const sx = mix(muted ? cx : 242, 359, dock), sy = mix(center + 96 * sc, yy, dock), chip = doubt ? orange : !r.pts ? "#282824" : solo ? gold : lime;
    if (out > 0) { alpha(out); band(sx, sy, 78 * sc, 32 * sc, 7, chip); end(); }
    text(pts ? `+${pts}` : doubt ? "0?" : "0", sx, sy, mix(20 * sc, mix(16, 19, roomy), dock) * (1 + 0.45 * changed), dock > 0.58 ? (pts > 5 || doubt ? ink : !pts ? gray : paper) : r.pts || doubt ? ink : gray, "A", 54); end();
    end();
  }

  const mine = rows.find((r) => r.id === v.me);
  if (finish > 0) {
    const top = TOP + full * n, bottom = foot - (v.hint ? 26 : 4), mid = (top + bottom) / 2 + (1 - finish) * 8, big = bottom - top > 84;
    alpha(finish);
    if (mine) {
      const pts = points(mine), sum = pts ? `+${pts}` : "0", grow = 1 + (v.bump && v.bump.from[v.me] !== mine.pts ? 0.25 * Math.sin(Math.PI * clamp(v.bump.k)) : 0);
      if (big) { avatar(mine.char, 58, mid, 50, smileOf(mine)); text(mine.name, 97, mid - 13, 17, TINT[mine.char], "C", 160, 0); text("Punctele tale", 97, mid + 11, 15, paper, "B", 180, 0); }
      else text("Punctele tale", 18, mid, 16, paper, "C", 230, 0);
      text(sum, 366, mid, (big ? 48 : Math.min(31, (bottom - top) * 0.9)) * grow, pts ? lime : gray, "A", 140, 1);
    }
    if (v.hint) text(v.hint, W / 2, foot - 15, 13, gray, "B", 350);
    end();
  }
  end(); end();

  if (t < final + 0.34) {
    text("Răspunsuri", 18, foot + 32, 14, gray, "B", 114, 0);
    const d = n > 5 ? 13 : 19;
    for (let i = 0; i < n; i++) { const p = curve(0.66, 0.95, (t - intro) / single - i); space(195 + (i - (n - 1) / 2) * d, foot + 32, 1); band(0, 0, d - 3, 10, 2, p ? TINT[rows[i].char] : "#3a3a35"); end(); }
    text(`${num} / ${n}`, 371, foot + 32, 16, paper, "C", 50, 1);
  } else {
    text(v.next ? "Urmează" : "Final de rundă", 18, foot + 32, 14, gray, "B", 144, 0); text(v.next || "CLASAMENT", 342, foot + 32, 17, paper, "A", 201, 1); icon("next", 360, foot + 32, 16, lime);
  }
}

