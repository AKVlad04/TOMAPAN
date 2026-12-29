// Personajele 3D: cadre randate dinainte, cu pupilele puse separat ca să poată privi oriunde. Nimic nu se randează pe telefon.
// Imaginile vin pe rând: foaia mică, comună, e destulă pentru chipuri; expresiile și varianta mare se cer doar unde apar.
import { calm, clamp } from "./ui.js";

/** Ochii [x, y, rx, ry], creștetul și mijlocul lui, în procente din cadru. Generat din randări, în design/m7.1. */
const PEOPLE = [
  [[[41.67, 55.25, 6.23, 7.56], [58.33, 55.25, 6.23, 7.56]], 25.2, 50.0],
  [[[43.96, 57.93, 5.35, 6.54], [56.64, 57.88, 5.33, 6.53]], 22.0, 49.9],
  [[[40.58, 54.73, 6.2, 7.53], [59.42, 54.73, 6.2, 7.53]], 21.8, 66.7],
  [[[50.0, 50.96, 9.73, 11.68]], 24.0, 49.9],
  [[[38.22, 56.32, 4.43, 5.48], [50.0, 49.57, 5.16, 6.19], [61.78, 56.32, 4.43, 5.48]], 24.5, 49.9],
  [[[42.23, 60.28, 5.65, 6.89], [57.77, 60.28, 5.65, 6.89]], 21.0, 49.9],
  [[[43.42, 55.82, 5.59, 6.83], [56.58, 55.82, 5.59, 6.83]], 20.8, 49.9],
  [[[41.78, 58.94, 5.66, 6.85], [58.82, 58.88, 5.64, 6.85]], 22.7, 45.6],
  [[[42.39, 65.44, 5.36, 6.49], [57.61, 65.44, 5.36, 6.49]], 42.5, 49.9],
  [[[38.9, 51.8, 6.21, 7.52], [61.1, 51.8, 6.21, 7.52]], 29.3, 54.6],
  [[[42.66, 53.39, 5.66, 6.82], [57.34, 53.39, 5.66, 6.82]], 21.8, 49.9],
  [[[41.71, 41.56, 5.96, 7.2], [58.28, 41.57, 5.97, 7.21]], 10.2, 49.9],
  [[[32.59, 55.2, 6.03, 7.83], [48.52, 56.28, 6.16, 7.91]], 27.0, 51.0],
  [[[36.51, 54.99, 5.32, 6.52], [50.88, 55.06, 5.34, 6.52]], 14.7, 61.5],
  [[[40.44, 62.49, 6.12, 7.51], [59.56, 62.49, 6.12, 7.51]], 13.3, 50.0],
  [[[31.17, 52.6, 4.73, 5.79], [43.89, 53.85, 4.62, 5.76]], 19.7, 49.3],
  [[[42.22, 47.1, 6.25, 7.59], [57.78, 47.1, 6.25, 7.59]], 26.0, 49.9],
  [[[45.83, 42.81, 5.94, 7.16], [60.72, 42.57, 5.71, 7.13]], 18.7, 57.6],
];
/** Cadrele unei foi, 4 pe rând; varianta mare le are doar pe primele opt. */
const FRAMES = ["happy", "blink", "calm", "shout", "worry", "win", "hide", "peek", "sleep", "mad", "waveA", "waveB", "clapA", "clapB"];
/** Cadrele de acțiune din jocurile de eliminare, în foaia lor, char/NN-act.webp: ține bomba sau sforile, e plin de funingine, aleargă, stă jos. */
const ACT = ["tine", "tineGrija", "tinePanica", "funingine", "panica", "fugaA", "fugaB", "sede", "sedeCalm", "trist"];
const COMMON = ["happy", "blink", "win"]; // cadrele din foaia comună, char/all.webp: câte trei de personaj, 9 pe rând
const NEAREST = { hide: "blink", sleep: "blink", waveA: "win", waveB: "win", clapA: "win", clapB: "win", sede: "win" }; // cât se încarcă foaia; restul seamănă cu happy
const CLOSED = ["blink", "win", "hide", "sleep", "waveA", "waveB", "clapA", "clapB", "sede"];

const live = new Set();
const ready = new Set(), asked = new Set(); // foile încărcate și cele cerute
function want(url) {
  if (asked.has(url)) return;
  asked.add(url);
  const img = new Image();
  img.onload = () => (img.decode?.() ?? Promise.resolve()).catch(() => {}).then(() => { ready.add(url); for (const g of live) if (g.waits === url) frame(g, g.now); });
  img.onerror = () => { asked.delete(url); }; // se cere din nou la următoarea expresie
  img.src = url;
}

const sheetOf = (c, kind = "") => `/img/char/${String(c).padStart(2, "0")}${kind}.webp`;
/** Aduce din timp foile de care va avea nevoie o partidă. */
export const stock = (c) => { want(sheetOf(c)); want(sheetOf(c, "-act")); };

/** Arată cadrul `m`, din cea mai bună foaie sosită deja. */
function frame(g, m) {
  const c = Number(g.dataset.c), act = ACT.indexOf(m), k = act < 0 ? FRAMES.indexOf(m) : act, big = act < 0 && g.dataset.size === "big" && k < 8, url = sheetOf(c, act >= 0 ? "-act" : big ? "-big" : ""), rows = act >= 0 ? 3 : big ? 2 : 4;
  g.now = m;
  g.waits = null;
  let shown = m, src = url, at = [(k % 4) / 3, (k >> 2) / (rows - 1)], size = `400% ${rows * 100}%`;
  if (!ready.has(url)) {
    if (g.dataset.size || !COMMON.includes(m)) { g.waits = url; want(url); }
    shown = COMMON.includes(m) ? m : NEAREST[m] ?? "happy";
    const i = c * 3 + COMMON.indexOf(shown);
    [src, at, size] = ["/img/char/all.webp", [(i % 9) / 8, Math.floor(i / 9) / 5], "900% 600%"];
  }
  g.querySelector(".fr").style.background = `url(${src}) ${at[0] * 100}% ${at[1] * 100}%/${size} no-repeat`;
  g.classList.toggle("inchis", CLOSED.includes(shown));
  g.classList.toggle("degete", shown === "peek");
}

class Guy extends HTMLElement {
  connectedCallback() { live.add(this); frame(this, this.busy ? this.now : this.dataset.m); }
  disconnectedCallback() { live.delete(this); clearTimeout(this.t); this.stop?.(); }
}
customElements.define("tp-guy", Guy);

/** o: { size: "mid" (foaia cu toate expresiile) sau "big", look: [x, y], crown, style, cls, inside } */
export function guy3d(c, m = "happy", { size = "", look: [x, y] = [0, 0], crown, style = "", cls = "", inside = "" } = {}) {
  const [eyes, cap, capx] = PEOPLE[c];
  return `<tp-guy class="g ${cls}" data-c="${c}" data-m="${m}" data-size="${size}" data-look="${x},${y}" style="--lx:${x};--ly:${y};${style}" aria-hidden="true"><span class="corp"><span class="fr"></span>${eyes.map(([ex, ey, rx, ry]) => `<i class="ey" style="left:${ex}%;top:${ey}%;width:${rx * 2}%;height:${ry * 2}%"><b></b></i>`).join("")}${crown ? `<img class="cor" src="/img/obj/coroana.webp" alt="" style="top:${cap + 2.5}%;left:${capx - 13.5}%">` : ""}</span>${inside}</tp-guy>`;
}

/** Expresia de bază; cu `ms`, revine singură la cea dinainte. */
export function face(g, m, ms) {
  if (!g) return;
  clearTimeout(g.t);
  if (!ms) g.dataset.m = m;
  frame(g, m);
  if (ms) g.t = setTimeout(() => frame(g, g.dataset.m), ms);
}
/** Unde privește, −1…1 pe fiecare direcție. `keep`: de acum înainte, nu doar o clipă. */
export function glance(g, x, y, keep) {
  g.style.setProperty("--lx", x);
  g.style.setProperty("--ly", y);
  if (keep) g.dataset.look = `${x},${y}`;
}
const back = (g) => glance(g, ...g.dataset.look.split(","));
export function hop(g) { g.classList.remove("sare"); void g.offsetWidth; g.classList.add("sare"); }
/** Răspunsul la o atingere: un salt vesel. */
export function tap(g) { if (!g || g.busy) return; hop(g); face(g, "win", 750); }

const awake = () => [...live].filter((g) => !g.busy && !g.classList.contains("inchis") && g.now !== "peek" && g.offsetParent);
// Clipitul: un singur ceas, un singur personaj odată, la intervale neregulate.
let following = false;
if (!calm) (function clock() {
  setTimeout(() => {
    const list = document.hidden ? [] : awake().filter((g) => !ACT.includes(g.now)), // clipitul n-are cadru cu brațele în acțiune
      g = list[Math.floor(Math.random() * list.length)];
    if (g) {
      face(g, "blink", 120);
      if (Math.random() < 0.3 && !following) { glance(g, Math.random() * 1.6 - 0.8, Math.random() * 0.8 - 0.4); setTimeout(() => back(g), 1100); }
    }
    clock();
  }, 900 + Math.random() * 1500);
})();

// Ochii urmăresc degetul sau cursorul, apoi revin.
let wait = 0, rest;
function follow(e) {
  if (wait || !live.size) return;
  wait = requestAnimationFrame(() => {
    wait = 0;
    following = true;
    clearTimeout(rest);
    const list = awake().map((g) => [g, g.getBoundingClientRect()]);
    for (const [g, r] of list) {
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height * 0.55), d = Math.hypot(dx, dy) || 1, k = clamp(d / 90, 0, 1);
      glance(g, ((dx / d) * k).toFixed(2), ((dy / d) * k).toFixed(2));
    }
    rest = setTimeout(() => { following = false; live.forEach(back); }, 1400);
  });
}
addEventListener("pointermove", follow, { passive: true });
addEventListener("pointerdown", follow, { passive: true });

// ---------- cele opt reacții: cadre și obiecte randate, în ordinea din rules.js ----------

const prop = (name, x, y, w, cls = "", style = "") => `<img src="/img/obj/${name}.webp" alt="" class="${cls}" style="left:${x}%;top:${y}%;width:${w}%;${style}">`;
const middle = (c) => { const eyes = PEOPLE[c][0], a = eyes[0], z = eyes.at(-1); return { x: (a[0] + z[0]) / 2, y: (a[1] + z[1]) / 2, w: z[0] - a[0] }; };
const REACTION = [
  { frames: ["waveA", "waveB"], step: 190 },
  { frames: ["win"], cls: "rade", props: (c) => { const o = middle(c); return [-1, 1].map((s, i) => prop("lacrima", o.x + s * (o.w / 2 + 8), o.y + 4, 6, "lac", `--s:${s};--i:${i}`)).join(""); } },
  { frames: ["happy"], props: (c) => PEOPLE[c][0].map(([x, y, rx]) => prop("inima", x, y, rx * 2.7, "bate")).join("") + [[24, 26, 11], [50, 8, 14], [77, 24, 11]].map(([x, y, w], i) => prop("inima", x, y, w, "urca", `--i:${i}`)).join("") },
  { frames: ["calm"], props: (c) => { const o = middle(c); return prop("ochelari", o.x, o.y + 1, Math.max(34, o.w * 2.35), "cade"); } },
  { frames: ["mad"], props: () => prop("manusa", 21, 70, 19, "box", "--s:1;--i:0") + prop("manusa", 79, 70, 19, "box", "--s:-1;--i:1;scale:-1 1") },
  { frames: ["clapA", "clapB"], step: 140 },
  { frames: ["sleep"], props: () => [[70, 30, 7], [77, 20, 9], [85, 8, 11]].map(([x, y, w], i) => prop("z", x, y, w, "urca", `--i:${i}`)).join("") },
  { frames: ["mad"], cls: "tremura", props: () => prop("abur", 17, 38, 15, "abur", "--s:-1;--i:0") + prop("abur", 83, 38, 15, "abur", "--s:1;--i:1") },
];
/** Personajul surprins în reacția `r`, pentru butoanele din meniu. */
export const pose = (c, r) => guy3d(c, REACTION[r].frames[0], { inside: `<span class="rx">${REACTION[r].props?.(c) ?? ""}</span>` });
/** Joacă reacția; una nouă o înlocuiește pe cea în curs. */
export function react(g, r, ms = 2100) {
  g.stop?.();
  const { frames, step, cls, props } = REACTION[r], extra = document.createElement("span");
  extra.className = "rx viu";
  extra.innerHTML = props?.(Number(g.dataset.c)) ?? "";
  g.busy = true;
  clearTimeout(g.t);
  g.append(extra);
  frame(g, frames[0]);
  if (cls) g.classList.add(cls); else hop(g);
  let n = 0;
  const flip = step && !calm ? setInterval(() => frame(g, frames[++n % 2]), step) : 0, end = setTimeout(() => g.stop?.(), ms);
  g.stop = () => {
    clearInterval(flip);
    clearTimeout(end);
    extra.remove();
    if (cls) g.classList.remove(cls);
    g.busy = false;
    g.stop = null;
    if (g.isConnected) frame(g, g.dataset.m);
  };
}
