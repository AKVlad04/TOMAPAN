// Cele opt reacții din lobby: aceeași siluetă, plus expresie, deformări și accesorii desenate, scoase la final.
import { BODY, TINT, guy } from "./art.js";
import { calm, html } from "./ui.js";

const INK = "#0c0c0a", RED = "#ff4b45";
const line = (d, color, w, extra = "") => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
/** Mână cu patru degete, în culoarea personajului, cu contur ca să se vadă și peste corp. */
const hand = (tint) => { const d = "M-9 3-17-6M-6-7-10-22M1-9V-25M8-6 12-20"; return `${line(d, INK, 12.5)}<circle r="13" fill="${INK}"/>${line(d, tint, 7.5)}<circle r="10.5" fill="${tint}"/>`; };
const heart = "M0 9C-15-1-11-12-5-12-2-12 0-10 0-7 0-10 2-12 5-12 11-12 15-1 0 9z";
const glove = (c) => `<path fill="${c}" stroke="${INK}" stroke-width="4" stroke-linejoin="round" d="M-14 6V-9C-14-20 14-20 14-9V6zM-14-2c-9-1-9-13-1-13"/><path fill="#fff" stroke="${INK}" stroke-width="4" stroke-linejoin="round" d="M-12 6h24v9h-24z"/>`;
const brows = (eyes, lift = 0) => eyes.map(([x, y, r]) => { const s = eyes.length === 1 ? 0 : Math.sign(50 - x), a = r + 4; return s ? line(`M${x - s * a} ${y - r - 7 - lift}L${x + s * a} ${y - r + 3 - lift}`, INK, 6.5) : line(`M${x - a} ${y - r - 5 - lift}L${x} ${y - r + 2 - lift}L${x + a} ${y - r - 5 - lift}`, INK, 6.5); }).join("");
const at = (x, y, inner, cls = "", k = 1) => `<g transform="translate(${x} ${y}) scale(${k})"><g class="${cls}">${inner}</g></g>`;
const smirk = ([x, y]) => line(`M${x - 11} ${y + 2}Q${x + 4} ${y + 9} ${x + 13} ${y - 6}`, INK, 5.5);

const jab = (dx) => [[0, 0, 1], [dx * -0.2, 5, 0.92], [dx, -22, 1.5], [0, 0, 1]].map(([x, y, k]) => ({ transform: `translate(${x}px,${y}px) scale(${k})` }));
const turn = (...degs) => degs.map((r) => ({ transform: `rotate(${r}deg)` }));

/**
 * mood: expresia; hide: ce dispare din față (eyes, mouth); ms: durata; body: mișcarea întregului personaj;
 * back și front: desenul din spatele și din fața corpului; skin: între corp și ochi; parts: selector → [cadre, opțiuni].
 */
const REACTION = [
  { // salut
    mood: "win", ms: 1900, body: [{}, { transform: "scale(1.06,.92)", offset: 0.1 }, { transform: "translateY(-13%) rotate(-5deg)", offset: 0.24 }, { transform: "rotate(-5deg)", offset: 0.4 }, { transform: "rotate(-5deg)", offset: 0.88 }, {}],
    front: ({ tint }) => at(84, 84, `${line("M0 0 15-38", INK, 18)}${line("M0 0 15-38", tint, 11)}${at(17, -47, hand(tint))}`, "arm"),
    parts: { ".arm": [turn(70, -14, 24, -14, 24, -14, 24, 0, 70)] },
  },
  { // râs
    mood: "win", ms: 1900, body: Array.from({ length: 13 }, (_, i) => ({ transform: i === 0 || i === 12 ? "none" : i % 2 ? `scale(1.09,.85) rotate(${i % 4 === 1 ? -4 : 4}deg)` : `translateY(-7%) scale(.95,1.08) rotate(${i % 4 ? 6 : -6}deg)` })),
    front: ({ eyes, char }) => [eyes[0], eyes.at(-1)].map(([x, y, r], i) => at(x + (i ? r + 3 : -r - 3), y + 2, `<path fill="${char === 3 ? "#fff" : "#4a93ff"}" stroke="${INK}" stroke-width="2.5" d="M0-9C6-1 7 2 7 5A7 7 0 0 1-7 5C-7 2-6-1 0-9z"/>`, `tear t${i}`)).join(""),
    parts: {
      ".mo.win": [[{ transform: "none" }, { transform: "scale(1.35,1.6)" }, { transform: "scale(1.2,1.1)" }, { transform: "scale(1.35,1.6)" }, { transform: "none" }]],
      ".t0": [[{ transform: "scale(0)" }, { transform: "translate(-16px,-12px) rotate(50deg)", offset: 0.35 }, { transform: "translate(-34px,26px) rotate(20deg)", opacity: 1 }], { duration: 620, iterations: 3 }],
      ".t1": [[{ transform: "scale(0)" }, { transform: "translate(16px,-12px) rotate(-50deg)", offset: 0.35 }, { transform: "translate(34px,26px) rotate(-20deg)", opacity: 1 }], { duration: 620, iterations: 3 }],
    },
  },
  { // inimă
    mood: "happy", hide: "eyes", ms: 2200, body: [{}, { transform: "scale(1.07,.92)" }, { transform: "scale(.96,1.07)" }, { transform: "scale(1.06,.93)" }, { transform: "scale(.97,1.05)" }, {}],
    front: ({ eyes }) => eyes.map(([x, y, r]) => at(x, y + 1, `<path d="${heart}" fill="${RED}" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>`, "eyeheart", r / 9)).join("") + [[20, 14, 1], [52, 0, 1.4], [82, 12, 1.1]].map(([x, y, k], i) => at(x, y, `<path d="${heart}" fill="${RED}" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/>`, `rise r${i}`, k)).join(""),
    parts: {
      ".eyeheart": [[0, 1.3, 0.95, 1.2, 0.95, 1.2, 1, 0].map((k) => ({ transform: `scale(${k})` }))],
      ".rise": [[{ transform: "translateY(26px) scale(0)", opacity: 1 }, { transform: "translate(-5px,2px) scale(1)", opacity: 1, offset: 0.3 }, { transform: "translate(5px,-16px)", opacity: 1, offset: 0.7 }, { transform: "translate(-2px,-34px) scale(.7)", opacity: 0 }], { duration: 1300, stagger: 330 }],
    },
  },
  { // ochelari de soare
    mood: "calm", hide: "mouth", ms: 2300, body: [{}, { transform: "none", offset: 0.17 }, { transform: "scale(1.08,.9)", offset: 0.23 }, { transform: "rotate(-7deg)", offset: 0.42 }, { transform: "rotate(-7deg)", offset: 0.6 }, { transform: "rotate(6deg)", offset: 0.75 }, { transform: "none" }],
    front: ({ eyes, mouth }) => {
      const lens = eyes.map(([x, y, r]) => { const w = r + 5; return `<path d="M${x - w} ${y - r * 0.8}H${x + w}L${x + w - 4} ${y + r}H${x - w + 5}z" fill="${INK}" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/><path class="glint" fill="#c6ff1a" d="M${x - w + 6} ${y + r - 4} ${x - w + 13} ${y - r * 0.8 + 4}h5L${x - w + 11} ${y + r - 4}z"/>`; });
      const [a, z] = [eyes[0], eyes.at(-1)], bar = `M${a[0] - a[2] - 13} ${a[1] - a[2] * 0.6 - 2}${eyes.map(([x, y, r]) => `L${x} ${y - r * 0.6}`).join("")}L${z[0] + z[2] + 13} ${z[1] - z[2] * 0.6 - 2}`;
      return `${smirk(mouth)}<g class="shades">${line(bar, "#fff", 9)}${line(bar, INK, 4)}${lens.join("")}</g>`;
    },
    parts: {
      ".shades": [[{ transform: "translateY(-110px) rotate(-24deg)" }, { transform: "translateY(4px)", offset: 0.17 }, { transform: "translateY(-5px)", offset: 0.24 }, { transform: "none", offset: 0.3 }, { transform: "none", offset: 0.88 }, { transform: "translateY(-110px) rotate(20deg)" }]],
      ".glint": [[{ transform: "none" }, { transform: "none", offset: 0.4 }, { transform: "translateX(9px)", offset: 0.55 }, { transform: "none", offset: 0.7 }, { transform: "none" }]],
    },
  },
  { // provocare
    mood: "calm", hide: "mouth", ms: 1900, body: [{}, { transform: "translateY(-8%) rotate(-4deg)" }, { transform: "scale(1.05,.94)" }, { transform: "translateY(-8%) rotate(4deg)" }, { transform: "scale(1.05,.94)" }, { transform: "translateY(-8%) rotate(-4deg)" }, {}],
    front: ({ eyes, mouth, char }) => { const c = char === 8 || char === 0 ? "#ffd21a" : RED; return `${brows(eyes)}${smirk(mouth)}${at(8, 82, glove(c), "fist f0")}${at(92, 82, `<g transform="scale(-1 1)">${glove(c)}</g>`, "fist f1")}`; },
    parts: { ".f0": [jab(24), { duration: 620, iterations: 3 }], ".f1": [jab(-24), { duration: 620, iterations: 2, delay: 310 }] },
  },
  { // aplauze
    mood: "win", ms: 2000, body: [0, -5, 0, -5, 0, -5, 0, -5, 0, -5, 0].map((y, i) => ({ transform: `translateY(${y}%) scale(${i % 2 ? "1,1" : "1.03,.96"})` })),
    front: ({ tint, mouth: [, y] }) => `${at(50, Math.min(y, 74) + 8, [-62, -34, 0, 34, 62].map((r) => line("M0-34V-45", "#fff", 5, `transform="rotate(${r})"`)).join(""), "clap")}${at(34, 92, `<g transform="rotate(16)">${hand(tint)}</g>`, "h0")}${at(66, 92, `<g transform="scale(-1 1) rotate(16)">${hand(tint)}</g>`, "h1")}`,
    parts: {
      ".h0": [[{ transform: "translateX(-20px) rotate(-14deg)" }, { transform: "translateX(5px)" }, { transform: "translateX(-20px) rotate(-14deg)" }], { duration: 400, iterations: 5, easing: "ease-in" }],
      ".h1": [[{ transform: "translateX(20px) rotate(14deg)" }, { transform: "translateX(-5px)" }, { transform: "translateX(20px) rotate(14deg)" }], { duration: 400, iterations: 5, easing: "ease-in" }],
      ".clap": [[{ opacity: 0, transform: "scale(.7)" }, { opacity: 0, transform: "scale(.7)", offset: 0.44 }, { opacity: 1, transform: "scale(1)", offset: 0.52 }, { opacity: 0, transform: "scale(1.25)", offset: 0.85 }, { opacity: 0 }], { duration: 400, iterations: 5 }],
    },
  },
  { // somn
    mood: "sleep", ms: 2900, body: [{}, { transform: "scale(1.1,.82) rotate(3deg)", offset: 0.16 }, { transform: "scale(1.03,.93) rotate(4deg)", offset: 0.38 }, { transform: "scale(1.1,.82) rotate(5deg)", offset: 0.6 }, { transform: "scale(1.03,.93) rotate(4deg)", offset: 0.82 }, { transform: "scale(.95,1.08)", offset: 0.93 }, {}],
    front: ({ mouth: [x, y] }) => `${at(x + 13, y + 3, `<circle cx="7" cy="2" r="9" fill="#bfe0ff" stroke="${INK}" stroke-width="3"/><path d="M3-1q1-4 5-4" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`, "bubble")}${[[72, 18, 0.8], [86, 0, 1.15], [104, -20, 1.5]].map(([a, b, k], i) => at(a, b, `<path fill="#fff" stroke="${INK}" stroke-width="3" paint-order="stroke" d="M-8-9H8V-4L-1 4H8V9H-8V4L1-4H-8z"/>`, `rise z${i}`, k)).join("")}`,
    parts: {
      ".bubble": [[0, 1, 0.45, 1.25, 0.5, 1.35, 0].map((k) => ({ transform: `scale(${k})` }))],
      ".rise": [[{ transform: "translate(-14px,16px) scale(0)", opacity: 1 }, { transform: "none", opacity: 1, offset: 0.35 }, { transform: "translate(4px,-6px) rotate(10deg)", opacity: 1, offset: 0.75 }, { transform: "translate(8px,-16px) rotate(14deg)", opacity: 0 }], { duration: 1500, stagger: 420 }],
    },
  },
  { // furie
    mood: "calm", hide: "mouth", ms: 2000, body: [{}, { transform: "scale(1.1,.82)", offset: 0.14 }, ...Array.from({ length: 14 }, (_, i) => ({ transform: `translateX(${i % 2 ? 4 : -4}%) scale(1.04,1.03)`, offset: 0.2 + i * 0.045 })), { transform: "scale(1.12,.84)", offset: 0.88 }, {}],
    skin: ({ body, char }) => `<path class="heat" d="${body}" fill="${char === 8 ? "#a80f0a" : "#ff2412"}" opacity=".85"/>`,
    back: () => [[4, 34, -1], [96, 34, 1]].map(([x, y, s]) => at(x, y, `<g transform="scale(${s} 1)" fill="#fff"><circle cx="10" cy="0" r="7"/><circle cx="22" cy="-6" r="9"/><circle cx="24" cy="6" r="7"/></g>`, s < 0 ? "steam s0" : "steam s1")).join(""),
    front: ({ eyes, mouth: [x, y] }) => `${brows(eyes, -2)}<path d="M${x - 15} ${y - 6}H${x + 15}V${y + 8}H${x - 15}z" fill="#fff" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>${line(`M${x - 5} ${y - 6}V${y + 8}M${x + 5} ${y - 6}V${y + 8}`, INK, 3.5)}`,
    parts: {
      ".heat": [[{ opacity: 0 }, { opacity: 0.85, offset: 0.25 }, { opacity: 0.85, offset: 0.85 }, { opacity: 0 }]],
      ".s0": [[{ transform: "scale(0)", opacity: 1 }, { transform: "translate(-6px,-4px) scale(1)", opacity: 1, offset: 0.4 }, { transform: "translate(-20px,-12px) scale(1.35)", opacity: 0 }], { duration: 560, iterations: 3, delay: 240 }],
      ".s1": [[{ transform: "scale(0)", opacity: 1 }, { transform: "translate(6px,-4px) scale(1)", opacity: 1, offset: 0.4 }, { transform: "translate(20px,-12px) scale(1.35)", opacity: 0 }], { duration: 560, iterations: 3, delay: 240 }],
    },
  },
];

/** Personajul surprins în mijlocul reacției `r`: așa arată și butoanele din meniu. */
export function pose(char, r) {
  const x = REACTION[r], [body, eyes, mouth] = BODY[char], b = { char, body, eyes, mouth, tint: TINT[char] };
  return guy(char, x.mood).replace('class="guy', `class="guy fx${x.hide ? ` no-${x.hide}` : ""}`)
    .replace(/(<svg[^>]*>)(<path[^>]*>)/, (_, open, skin) => `${open}${x.back?.(b) ?? ""}${skin}${x.skin?.(b) ?? ""}`).replace("</svg>", `${x.front(b)}</svg>`);
}

/** Joacă reacția pe `svg`; întoarce desenul temporar. O reacție nouă o înlocuiește pe cea în curs. */
export function react(ctx, svg, char, r, rest) {
  const x = REACTION[r], now = html(pose(char, r));
  svg.replaceWith(now);
  now.style.transformOrigin = "50% 100%";
  if (!calm) {
    now.animate(x.body, { duration: x.ms, easing: "ease-in-out" });
    for (const [part, [frames, { stagger = 0, ...how } = {}]] of Object.entries(x.parts)) {
      now.querySelectorAll(part).forEach((el, i) => el.animate(frames, { duration: x.ms, easing: "ease-in-out", fill: "both", ...how, delay: (how.delay ?? 0) + i * stagger }));
    }
  }
  ctx.after(x.ms, () => { if (now.isConnected) now.replaceWith(html(guy(char, rest))); });
  return now;
}
