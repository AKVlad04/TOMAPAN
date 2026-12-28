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
const flame = new Image();
flame.src = "/img/obj/flacara.webp"; // seria de la Fulger; dacă lipsește, rămân textul și punctele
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
function text(value, x, y, sz, col, f = "A", max = 380, anchor = 0.5, spacing = 0, least = 0.6) {
  if (sz <= 0) return;
  spacing *= EM / 1000;
  let str = String(value), arr = layout(str, f);
  const total = () => arr.reduce((s, v) => s + v[1] + spacing, 0) - spacing;
  // Un răspuns foarte lung se scurtează, ca să nu devină ilizibil.
  if (total() * sz * least > max * EM) {
    let room = (max * EM) / (sz * least), n = 0;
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
const widthOf = (str, f, spacing) => layout(str, f).reduce((w, v) => w + v[1] + (spacing * EM) / 1000, 0);
/** Un răspuns prea lung pentru un rând mare se rupe la spațiul cel mai apropiat de mijloc. */
function lines(str) {
  if (widthOf(str, "A", -23) * 33 * 0.62 <= 274 * EM) return [str];
  const cuts = [...str.matchAll(/ /g)].map((m) => m.index).sort((a, b) => Math.abs(a - str.length / 2) - Math.abs(b - str.length / 2));
  return cuts.length ? [str.slice(0, cuts[0]), str.slice(cuts[0] + 1)] : [str];
}
function icon(id, x, y, sz, color) { space(x - sz / 2, y - sz / 2, sz / 24); g.fillStyle = color; g.fill(path(PATH[id]), "evenodd"); end(); }

const MOUTH = { 1: "M-13 -3Q0 12 13 -3", 0: "M-10 0H10", "-1": "M-14 3q5 -8 9.3 0t9.3 0 9.3 0 9.3 0", 4: "M-12 4Q-5 -6 1 1T13 -4" };
const HEAD = [8, 3, 15, 6, 4, 2, 5, 6, 34, 18, 4, 1, 12, 4, 3, 1, 6, 3]; // vârful capului fiecărui personaj, pentru coroană
/**
 * smile: −1 trist, 0 neutru, 1 zâmbet, 2 victorie, 3 mirat, 4 confuz. blink: 1 = ochi închiși. look: unde privește, −1…1.
 * squash: turtire elastică pe verticală, cu tălpile pe loc (negativ = întindere). crown: 0–1, coroana cade pe cap.
 */
function avatar(id, x, y, size, { smile = 1, blink = 0, rot = 0, crown = 0, look = [0, 0], squash = 0, blush = 0 } = {}) {
  if (size <= 0) return;
  const [body, eyes, [mx, my], extra = []] = BODY[id];
  space(x, y, size / 100, rot); g.translate(0, 50); g.scale(1 + squash * 0.6, 1 - squash); g.translate(-50, -100); g.fillStyle = TINT[id]; g.fill(path(body));
  for (const [color, d] of extra) { g.fillStyle = color; g.fill(path(d)); }
  eyes.forEach(([cx, cy, r], i) => {
    const big = smile === 3 ? 1.15 : smile === 4 && i % 2 ? 0.74 : 1, [lx, ly] = smile === 4 ? [0.75, -0.8] : look;
    if (blink > 0.85) { space(cx, cy, r / 10); g.lineWidth = 5; g.strokeStyle = ink; g.lineCap = "round"; g.stroke(path("M-10 0Q0 8 10 0")); end(); return; }
    space(cx, cy, big); g.scale(1, 1 - 0.92 * blink); disc(0, 0, r, paper); disc(r * 0.4 * lx, 1 + r * 0.4 * ly, r * 0.56, ink); end();
  });
  if (blush > 0) { alpha(blush * 0.5); for (const side of [-1, 1]) disc(mx + side * 24, my - 4, 6, "#ff3d5a"); end(); }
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
function fire(x, y, h, turn = 0) { if (h <= 0 || !flame.naturalWidth) return; const w = (h * flame.naturalWidth) / flame.naturalHeight; space(x, y, 1, turn); g.drawImage(flame, -w / 2, -h, w, h); end(); }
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
const wrong = (r) => !r.right && r.status !== "empty" && !unsure(r);
/** La Unic: corect, dar l-a mai scris cineva, deci nu mai ia nimic. */
const voided = (r) => r.right && !r.pts;
/** Expresia de repaus, după punctele care se văd acum, nu după cele finale. */
const rest = (r, pts) => (r.status === "empty" ? { smile: -1, look: [0.9, 0.5], blush: 1 } : unsure(r) ? { smile: 4 } : wrong(r) ? { smile: -1, blink: 1, squash: 0.08 } : pts ? { smile: pts >= 10 ? 2 : 1 } : { smile: -1, look: [0, 0.9], squash: 0.1 });

/**
 * Punctele care se pot arăta la momentul t fără să trădeze ce urmează: +10 pentru orice răspuns corect, 5 abia când
 * apare dublura (la Unic, 0 pentru amândoi), 20 abia după ultimul jucător. La final coincid mereu cu cele de la server, care sunt în rows.
 */
export function shownPoints({ rows, bonus }, i, t) {
  const r = rows[i], { intro, single } = REVEAL, same = (x) => r.key && x.key === r.key;
  if (voided(r)) {
    const lost = rows.slice(0, i).some(same) ? i : rows.findIndex((x, k) => k > i && same(x));
    return lost < 0 ? 0 : Math.round(mix(10, 0, curve(0.4, 0.58, (t - intro) / single - lost)));
  }
  if (r.pts === 5 && !rows.slice(0, i).some(same)) {
    const twin = rows.findIndex((x, k) => k > i && same(x));
    return twin < 0 ? 5 : Math.round(mix(10, 5, curve(0.4, 0.58, (t - intro) / single - twin)));
  }
  return r.pts === 20 && bonus ? Math.round(mix(10, 20, curve(0.42, 0.62, (t - intro - rows.length * single) / REVEAL.bonus))) : r.pts;
}

/**
 * v: { i, count, cat, title, next, letter, round, rows, me, hint, bonus, streak, bump }. Un rând: { id, char, name, answer, key, ms, pts, right, status, voted, streak, bonus }.
 * streak: a câta categorie la rând o câștigă primul, la Fulger; de la 2 se vede flacăra, iar bonusul seriei stă separat de puncte.
 * bump: { from: { jucător: puncte }, k } cât timp punctele se schimbă după un vot. `leave` 0–1: categoria iese din scenă.
 */
export function drawReveal(target, v, t, H, leave = 0) {
  g = target;
  const { rows } = v, n = rows.length, { intro, single } = REVEAL, final = intro + n * single, { foot, fit, len, slim, full, sc } = frame(H, n);
  rect(0, -60, W, H + 160, ink); chrome(v, H);
  if (t < 0) return;
  const lit = final + (v.bonus ? REVEAL.bonus : 0), over = lit + (v.streak ? REVEAL.streak : 0), finish = curve(over, over + REVEAL.finish, t);
  g.save(); g.beginPath(); g.rect(0, 67, W, H - 67); g.clip(); g.translate(0, -leave * 18); title(v, H, t, leave);
  alpha(1 - leave);

  // Răspuns repetat: cel de pe scenă și toate cele identice din tabel reacționează în același timp.
  const now = Math.floor((t - intro) / single), stage = rows[now], jn = (t - intro) / single - now;
  const twins = stage?.key ? rows.slice(0, now).filter((r) => r.key === stage.key).length : 0;
  const { bump } = v, change = (r) => (bump && bump.from[r.id] !== undefined ? r.pts - bump.from[r.id] : 0);
  const points = (i) => (change(rows[i]) ? Math.round(mix(bump.from[rows[i].id], rows[i].pts, ease(bump.k))) : shownPoints(v, i, t));
  // Bonusul: singurul corect iese din tabel în mijlocul scenei, își primește coroana, apoi se întoarce la loc.
  const lone = v.bonus ? rows.findIndex((r) => r.pts === 20) : -1, bk = lone < 0 ? 0 : (t - final) / REVEAL.bonus;
  const fly = curve(0, 0.2, bk) * (1 - curve(0.8, 1, bk));
  // Seria: cine a fost iar primul iese în față, iar flacăra crește cu el.
  const hot = v.streak ? rows.find((r) => r.streak === v.streak) : null, sk = hot ? (t - lit) / REVEAL.streak : 0, blaze = curve(0, 0.09, sk) * (1 - curve(0.9, 1, sk));
  let num = 0, encore = null;

  for (let i = 0; i < n; i++) {
    const r = rows[i], u = (t - intro) / single - i;
    if (u < 0) break;
    const j = clamp(u), appear = curve(0, 0.12, j), introPop = pop(j / 0.18), ptsIn = curve(0.21, 0.32, j), bg = curve(0.73, 0.98, j);
    // Fiecare piesă are drumul ei spre rând: personajul pleacă primul, iar timpul și punctele urcă ultimele, ca să nu treacă prin răspuns.
    const dock = curve(0.655, 1, j), av = curve(0.655, 0.86, j), a = curve(0.655, 0.9, j), my = curve(0.7, 0.97, j), out = 1 - dock;
    const hh = mix(len, full, finish), yy = TOP + hh * (i + 0.5), endY = TOP + len * i;
    const center = Math.max(TOP + 248 * fit, endY + (n > 5 ? 118 : 140) * Math.min(1, fit)), roomy = clamp((hh - 39) / 17);
    if (j >= 0.84) num++;
    const muted = r.status === "empty", doubt = unsure(r), col = doubt ? orange : TINT[r.char], pts = points(i), diff = change(r);

    const echo = twins && i <= now && r.key === stage.key, first = echo && twins === 1 && i < now;
    const same = echo ? curve(0.2, 0.3, jn) * (1 - (i < now ? curve(0.76, 0.9, jn) : curve(0.54, 0.64, jn))) : 0;
    const startled = echo && jn > 0.22 && jn < (twins > 1 && !voided(r) ? 0.62 : 0.42);
    // De la al treilea încolo sar toți, unul după altul; la primul duplicat, o singură tresărire și apoi dezamăgirea.
    const beat = !echo ? 0 : twins > 1 ? (jn - 0.22 - (now - i) * 0.025) / 0.19 : (jn - 0.22) / 0.2;
    let hop = beat > 0 && beat < (twins > 1 ? 2 : 1) ? Math.abs(Math.sin(Math.PI * beat)) : 0;
    const fall = first || (echo && voided(r)), loses = echo && voided(r) && (i === now || twins === 1);
    const down = fall ? curve(0.46, 0.58, jn) * (1 - curve(0.84, 1, jn)) : 0;
    const swing = bump ? Math.sin(Math.PI * clamp(bump.k)) : 0;
    if (diff > 0) hop = Math.abs(Math.sin(2 * Math.PI * clamp(bump.k)));

    alpha((i === lone ? 1 : 1 - 0.86 * fly) * (1 - 0.9 * blaze));
    if (bg > 0) {
      alpha(bg); rect(0, yy - hh / 2 + 1, W, hh - 2, r.id === v.me ? "#29231c" : "#1c1c19");
      if (same && i < now) { alpha(same); polygon([57, yy - hh / 2 + 1, W, yy - hh / 2 + 1, W, yy + hh / 2 - 1, 50, yy + hh / 2 - 1], paper); end(); }
      if (diff) { alpha(swing * 0.35); rect(0, yy - hh / 2 + 1, W, hh - 2, paper); end(); }
      if (r.id === v.me) polygon([0, yy - hh / 2, 6, yy - hh / 2, 3, yy + hh / 2, 0, yy + hh / 2], orange);
      polygon([336, yy - hh / 2 + 1, 390, yy - hh / 2 + 1, 390, yy + hh / 2 - 1, 326, yy + hh / 2 - 1], doubt ? orange : pts >= 20 ? gold : pts > 5 ? lime : pts ? "#373733" : "#232320");
      end();
    }

    alpha(appear);
    const cx = 195, cy = center - 85 * sc, flash = same > 0.5 && i < now;
    if (av < 1) { alpha(curve(0.05, 0.2, j) * (1 - curve(0.38, 0.6, j)) * 0.86); burst(cx, center - 84 * sc, sc * 0.94, col, j); end(); }

    // Răspunsul și cardul lui se mișcă împreună, deci textul nu poate ieși de pe card.
    const answer = r.answer || "Fără răspuns", split = lines(answer), long = split.length > 1;
    const small = mix(16, 19, roomy), sz = mix((muted ? 23 : 33) * sc, small, a), room = mix(274 * sc, slim ? 106 : 176, a), card = 1 - curve(0.66, 0.8, j);
    const wide = Math.min(room, (widthOf(answer, "A", -23) * sz) / EM), shape = mix(sc, 0.6, a) * (1 + 0.05 * hop);
    space(mix(cx, slim ? 136 : 61, a) + Math.sin(Math.PI * a) * 25, mix(center + 36 * sc, yy + (slim ? 0 : mix(8, 11, roomy)), a), 1, -0.036 * (1 - a));
    if (card > 0) {
      const mid = 0.5 * a * wide, w = Math.max(315 * shape, wide + 40 * shape) * introPop, h = 58 * shape * introPop;
      alpha(card); band(mid, 4 * shape, w, h, 13 * shape, same ? ink : TINT[r.char]); band(mid, 0, w, h, 13 * shape, muted ? "#333330" : doubt ? orange : paper); end();
    }
    const onCard = card > 0.5, tone = flash ? ink : onCard ? (muted ? paper : ink) : muted ? gray : doubt ? orange : paper;
    if (long && a < 1) {
      const fits = Math.min(24, Math.max(12, (274 * EM) / Math.max(...split.map((x) => widthOf(x, "A", -23))))) * sc;
      const k2 = shape / sc; alpha(1 - curve(0.2, 0.5, a)); split.forEach((x, k) => text(x, 0.5 * a * wide, (k ? 12 : -12) * shape, fits * k2, tone, "A", 274 * shape, 0.5, -23)); end();
    }
    alpha(long ? curve(0.45, 0.8, a) : 1); text(answer, 0, 0, long ? small : sz, tone, "A", long ? (slim ? 106 : 176) : room, long ? 0 : 0.5 * (1 - a), -23, long ? 0.6 : mix(0.36, 0.6, a)); end();
    const struck = !voided(r) || (long && a < 0.6) ? 0 : loses ? curve(0.42, 0.56, jn) : pts ? 0 : 1;
    if (struck) { const w = Math.min(long && slim ? 106 : 176 + (room - 176) * (1 - a), wide); rect(-w * 0.5 * (1 - a) - 4, -1, (w + 8) * struck, mix(5 * sc, 3, a), orange); }
    end();

    const sink = wrong(r) ? curve(0.3, 0.46, j) : 0, lift = hop * mix(13 * sc, hh * 0.16, av);
    const crowned = r.pts === 20 ? (i === lone ? clamp((bk - 0.28) / 0.16) : diff ? clamp(bump.k / 0.4) : 1) : diff && bump.from[r.id] === 20 ? 1 - clamp(bump.k / 0.4) : 0;
    const size = mix(89 * sc * introPop, Math.min(42, hh * 0.68), av) * (1 - 0.12 * Math.min(1, crowned) * av);
    const ax = mix(cx, 33, av) + (loses ? Math.sin(jn * 90) * 4 * down * (1 - curve(0.6, 0.8, jn)) : 0), ay = mix(cy + Math.sin(j * 6.28) * 2 * sc + 5 * sc * sink, yy + 3 * crowned, av) - lift;
    const face = j < 0.23 && av === 0 ? { smile: 0 } : { ...rest(r, pts) };
    face.blink = wrong(r) ? sink : Math.max(0, 1 - Math.abs(j - 0.48) / 0.048);
    face.squash = 0.1 * sink - 0.12 * hop;
    // Fără răspuns: se uită stânjenit dintr-o parte în alta.
    if (muted) face.look = [Math.cos(curve(0.3, 0.6, j) * Math.PI) * -0.95, 0.5];
    if (startled) Object.assign(face, { smile: 3, blink: 0 });
    else if (down) Object.assign(face, { smile: -1, blink: 0.45 * down, look: [0, 0.9 * down], squash: 0.17 * down });
    if (diff < 0) Object.assign(face, { smile: -1, blink: swing, squash: 0.28 * swing });
    face.rot = (1 - av) * (-0.09 + 0.13 * appear) + (doubt ? Math.sin(j * 25) * 0.09 * out : 0) + (muted ? Math.sin(j * 9) * 0.04 * out : 0);
    face.crown = crowned;
    if (i === lone && fly > 0) encore = { r, pts, face, ax, ay, size };
    else avatar(r.char, ax, ay, size, face);
    if (diff > 0 && r.pts === 20) confetti(ax, ay, 0.6, bump.k, TINT[r.char]);

    const mark = j > 0.2 ? pop((j - 0.2) / 0.16) : 0;
    if (doubt) {
      badge("?", ax + size * mix(0.52, -0.46, av), ay - size * 0.42, mix(30 * sc, 15, av) * mark, orange, Math.sin(j * 20) * 0.3 * out + 0.12);
      if (out > 0.3) for (const side of [-1, 1]) { alpha((out - 0.3) * mark); text("?", cx + side * (88 + 6 * Math.sin(j * 14 + side)) * sc, cy + (side * 14 - 8 * j) * sc, (side < 0 ? 38 : 26) * sc, orange); end(); }
    }
    if (same) badge("=", ax - size * 0.48, ay - size * 0.4, mix(30 * sc, 17, av) * same, voided(r) ? orange : i < now ? lime : paper);

    space(mix(cx, slim ? 58 : 61, a), mix(center - sc * 15, yy - (slim ? 0 : mix(8, 10, roomy)), a), 1);
    text(r.name, 0, 0, mix(22 * sc, mix(12, 14, roomy), a), flash ? ink : TINT[r.char], "C", mix(220, slim ? 70 : 120, a), 0.5 * (1 - a)); end();
    alpha(ptsIn);
    const ty = mix(center + 96 * sc, yy, my);
    if (!muted) {
      const tx = mix(155, 284, av), when = `${(r.ms / 1000).toFixed(1).replace(".", ",")} s`;
      if (i) { alpha(1 - av); watch(tx - 37 * sc, ty, 16 * sc, gray); end(); }
      else bolt(mix(155 - 42 * sc, 252, av), ty, j > 0.24 ? mix(27 * sc, 15, av) * pop((j - 0.24) / 0.2) : 0, Math.sin(j * 18) * 0.2 * out);
      text(when, tx, ty, mix(16 * sc, 13, av), flash ? ink : my > 0.8 ? gray : paper, "B", mix(67, 48, av));
    }
    const sx = mix(muted ? cx : 242, 359, av), docked = my > 0.6;
    if (my < 1) { alpha(1 - my); band(sx, ty, 78 * sc, 32 * sc, 7, doubt ? orange : pts ? lime : "#282824"); end(); }
    const pulse = fall ? Math.sin(Math.PI * clamp((jn - 0.4) / 0.2)) : diff ? swing : 0;
    const extra = r.bonus && (!hot || sk >= 0.9) ? 1 : 0; // bonusul seriei apare în rând după ce flacăra s-a stins
    if (extra) { fire(sx - 10, ty + 16, 15); text(`+${r.bonus}`, sx + 7, ty + 9, 13, pts > 5 ? ink : gold, "A", 30); }
    text(pts ? `+${pts}` : doubt ? "0?" : "0", sx, ty - 7 * extra, mix(20 * sc, mix(16, 19, roomy), my) * (1 + 0.45 * pulse), docked ? (pts > 5 || doubt ? ink : !pts ? gray : paper) : pts || doubt ? ink : gray, "A", 54);
    if (loses) { const k = clamp((jn - 0.42) / 0.34); if (k > 0 && k < 1) { alpha(1 - k * k); text("−10", sx, ty - (22 + 34 * k) * mix(sc, 0.7, av), mix(26 * sc, 18, av), orange, "A", 70); end(); } }
    end(); end(); end();
  }

  if (encore) {
    const { r, pts, face, ax, ay, size } = encore, s = Math.min(1, fit), ex = 195, ey = TOP + 205 * fit, joy = Math.abs(Math.sin(Math.PI * 2 * clamp((bk - 0.42) / 0.4)));
    alpha(fly); burst(ex, ey, 1.7 * s, gold, bk); end();
    avatar(r.char, mix(ax, ex, fly), mix(ay, ey - joy * 20 * s, fly), mix(size, 150 * s, fly), { ...face, squash: -0.1 * joy, rot: 0.06 * Math.sin(bk * 12) * fly });
    alpha(fly * curve(0.2, 0.3, bk));
    text(r.name, ex, ey + 103 * s, 24 * s, TINT[r.char], "C", 260);
    const big = 1 + 0.3 * Math.sin(Math.PI * clamp((bk - 0.42) / 0.24));
    band(ex, ey + 149 * s, 138 * s * big, 56 * s * big, 13, pts > 10 ? gold : lime); text(`+${pts}`, ex, ey + 149 * s, 36 * s * big, ink, "A", 120);
    alpha(curve(0.4, 0.5, bk)); text("SINGURUL CORECT", ex, ey + 197 * s, 17 * s, gold, "C", 300, 0.5, 40); end(); end();
  }
  if (lone >= 0) confetti(195, TOP + 205 * fit, 1.25, (bk - 0.42) / 0.9, TINT[rows[lone].char]);

  if (hot && blaze > 0) {
    const s = Math.min(1, fit), ex = 195, ey = TOP + 215 * fit, count = curve(0.2, 0.3, sk), grow = pop(sk / 0.16) * (1 + 0.035 * Math.sin(t * 17)), beat = 1 + 0.45 * Math.sin(Math.PI * clamp((sk - 0.24) / 0.16)), paid = hot.bonus > 0;
    alpha(blaze); burst(ex, ey - 20 * s, 1.75 * s, orange, sk);
    fire(ex, ey + 74 * s, (190 + 60 * count) * s * grow, 0.03 * Math.sin(t * 11));
    avatar(hot.char, ex, ey + 24 * s - Math.abs(Math.sin(sk * 14)) * 8 * s, 112 * s, { smile: 2, squash: -0.05 * Math.sin(sk * 28) });
    text(hot.name, ex, ey + 98 * s, 21 * s, TINT[hot.char], "C", 260);
    text(`${v.streak - (count < 0.5 ? 1 : 0)} LA RÂND`, ex, ey + 137 * s, 45 * s * beat, paper, "A", 330, 0.5, -20);
    alpha(curve(0.34, 0.44, sk));
    if (paid) { band(ex, ey + 186 * s, 176 * s, 44 * s, 11, gold); text(`BONUS +${hot.bonus}`, ex, ey + 186 * s, 25 * s, ink, "A", 160); }
    else text("Încă una și vine bonusul", ex, ey + 182 * s, 16 * s, gold, "C", 320);
    end(); end();
  }

  const mine = rows.find((r) => r.id === v.me);
  if (finish > 0) {
    const top = TOP + full * n, bottom = foot - (v.hint ? 26 : 4), mid = (top + bottom) / 2 + (1 - finish) * 8, big = bottom - top > 84;
    alpha(finish);
    if (mine) {
      const pts = points(rows.indexOf(mine)) + (mine.bonus || 0), sum = pts ? `+${pts}` : "0", grow = 1 + (change(mine) ? 0.25 * Math.sin(Math.PI * clamp(bump.k)) : 0);
      if (big) { avatar(mine.char, 58, mid, 50, rest(mine, pts)); text(mine.name, 97, mid - 13, 17, TINT[mine.char], "C", 160, 0); text("Punctele tale", 97, mid + 11, 15, paper, "B", 180, 0); }
      else text("Punctele tale", 18, mid, 16, paper, "C", 230, 0);
      text(sum, 366, mid, (big ? 48 : Math.min(31, (bottom - top) * 0.9)) * grow, pts ? lime : gray, "A", 140, 1);
    }
    if (v.hint) text(v.hint, W / 2, foot - 15, 13, gray, "B", 350);
    end();
  }
  end(); end();

  if (t < over + 0.34) {
    text("Răspunsuri", 18, foot + 32, 14, gray, "B", 114, 0);
    const d = n > 5 ? 13 : 19;
    for (let i = 0; i < n; i++) { const p = curve(0.66, 0.95, (t - intro) / single - i); space(195 + (i - (n - 1) / 2) * d, foot + 32, 1); band(0, 0, d - 3, 10, 2, p ? TINT[rows[i].char] : "#3a3a35"); end(); }
    text(`${num} / ${n}`, 371, foot + 32, 16, paper, "C", 50, 1);
  } else {
    text(v.next ? "Urmează" : "Final de rundă", 18, foot + 32, 14, gray, "B", 144, 0); text(v.next || "CLASAMENT", 342, foot + 32, 17, paper, "A", 201, 1); icon("next", 360, foot + 32, 16, lime);
  }
}

