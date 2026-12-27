// Desenele jocului: wordmark tăiat din blocuri, zece personaje cu expresii și iconițe pline.
export const LOGO = {
  T: [10, "M0 0H10V4H7V12H3V4H0z"], O: [10, "M2 0H8L10 2V10L8 12H2L0 10V2zM3.7 3.8V8.2H6.3V3.8z"], M: [12.6, "M0 12V0H3.7L6.3 4.5 8.9 0H12.6V12H9V6.5L6.3 10.6 3.6 6.5V12z"],
  A: [10, "M0 12V2.5L2.5 0H7.5L10 2.5V12H6.5V9.2H3.5V12zM3.5 3.6V6H6.5V3.6z"], P: [9.6, "M0 0H7.4L9.6 2.2V6.6L7.4 8.8H3.5V12H0zM3.5 3.2V5.6H6.2V3.2z"], N: [10.4, "M0 12V0H3.3L6.9 6.2V0H10.4V12H7.1L3.5 5.8V12z"],
};
export function logo(text = "TOMAPAN", colors = ["#c6ff1a", "#fff", "#ff6a1a", "#fff", "#c6ff1a", "#fff", "#ff6a1a"]) {
  let x = 0; const out = [...text].map((c, i) => { const [w, d] = LOGO[c]; const g = `<g transform="translate(${x.toFixed(2)} 0)"><path style="--i:${i}" fill="${colors[i]}" fill-rule="evenodd" d="${d}"/></g>`; x += w + 0.9; return g; }).join("");
  return `<svg class="logo" viewBox="-0.5 -3.5 ${(x + 1.2).toFixed(1)} 17" role="img" aria-label="TOMAPAN"><g transform="skewX(-7) translate(1.2 0)">${out}</g></svg>`;
}
export const TINT = ["#ff6a1a", "#c6ff1a", "#ffffff", "#4a93ff", "#ff83c8", "#ffd21a", "#a47bff", "#1fd6b4", "#ff4b45", "#e9c79a"];
// formă, ochi [x, y, r], gură [x, y]
export const BODY = [
  ["M8 100V50a42 42 0 0 1 84 0v50z", [[36, 48, 11], [64, 48, 11]], [50, 70]],
  ["M50 3c8 0 12 5 15 12l33 73c3 7-1 12-8 12H10c-7 0-11-5-8-12l33-73c3-7 7-12 15-12z", [[40, 52, 9.5], [61, 52, 9.5]], [50, 74]],
  ["M9 100V30L15 2l21 20h28L85 2l6 28v70z", [[34, 48, 11], [66, 48, 11]], [50, 71]],
  ["M28 6h44l25 44-12 50H15L3 50z", [[50, 42, 17]], [50, 74]],
  ["M22 100a24 24 0 0 1-9-45 22 22 0 0 1 15-34 24 24 0 0 1 44 0 22 22 0 0 1 15 34 24 24 0 0 1-9 45z", [[30, 50, 8], [50, 40, 9], [70, 50, 8]], [50, 72]],
  ["M50 1C75 25 92 45 92 67v33H8V67C8 45 25 25 50 1z", [[37, 55, 10], [63, 55, 10]], [50, 76]],
  ["M20 100V52a30 30 0 0 1 27-30V10a5 5 0 1 1 6 0v12a30 30 0 0 1 27 30v48z", [[39, 50, 10], [61, 50, 10]], [50, 71]],
  ["M8 100V46L18 12l13 19L42 3l12 26L68 6l5 27 14-15 5 28v54z", [[36, 54, 10], [65, 54, 10]], [50, 76]],
  ["M2 100a48 66 0 0 1 96 0z", [[37, 64, 9.5], [63, 64, 9.5]], [50, 83]],
  ["M7 100V38a21.5 21.5 0 0 1 43-5 21.5 21.5 0 0 1 43 5v62z", [[31, 44, 11], [69, 44, 11]], [50, 70]],
];
/** Personaj. Expresia se schimbă din clasă: m-calm, m-happy, m-worry, m-shout, m-win, m-shy, m-sleep. */
export function guy(char, mood = "calm") {
  const [body, eyes, [mx, my]] = BODY[char]; const ink = "#0c0c0a";
  return `<svg class="guy m-${mood}" viewBox="0 0 100 100" style="--t:${TINT[char]}" aria-hidden="true"><path fill="${TINT[char]}" d="${body}"/>
    <g class="eyes">${eyes.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${char === 2 ? ink : "#fff"}"/><circle class="pu" cx="${x}" cy="${y}" r="${r * 0.55}" fill="${char === 2 ? "#fff" : ink}"/>`).join("")}</g>
    <g class="lids">${eyes.map(([x, y, r]) => `<path d="M${x - r} ${y}q${r} ${-r * 1.3} ${2 * r} 0" fill="none" stroke="${ink}" stroke-width="5" stroke-linecap="round"/>`).join("")}</g>
    <g transform="translate(${mx} ${my})" fill="none" stroke="${ink}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"><path class="mo calm" d="M-10 0H10"/><path class="mo happy" d="M-13-3Q0 12 13-3"/><path class="mo worry" d="M-14 3q5-8 9.3 0t9.3 0 9.3 0"/><path class="mo shout" fill="${ink}" d="M-9 0a9 10 0 1 0 18 0 9 10 0 1 0-18 0z"/><path class="mo win" fill="${ink}" d="M-15-5H15Q13 13 0 13T-15-5z"/></g></svg>`;
}
export const CROWN_PATH = "M4 34 0 6l15 12L30 0l15 18L60 6l-4 28z";
export const BOLT = "M13.8 3.5 6.5 13.4h4.7l-1.4 7.1 7.7-10.2h-4.9z";
export const CROWN = `<svg class="crown" viewBox="0 0 60 36" aria-hidden="true"><path fill="#ffd21a" d="${CROWN_PATH}"/><path fill="#0c0c0a" d="M10 26h40v3.5H10z"/></svg>`;
const s = (d) => `<svg class="ico" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="${d}"/></svg>`;
export const PATH = {
  tari: "M3 1.5h3.5v21H3zM8 2.5h14l-4.5 5.5L22 13.5H8z", orase: "M1.5 22.5V9.5H7v-8h9.5v5h6v16zM9.7 4.5v3H14v-3zM9.7 10v3H14v-3zM4 12.5v3h2.5v-3zM17.3 9.5v3h2.5v-3zM9.7 16v6.5H14V16z",
  munti: "M.5 22.5 9 3l4.8 9L17 7.5l6.5 15zM9 8.7l-2 4.6 2.2-1 2.3 1.5z", ape: "M12 .8c4.5 5.4 8 9.5 8 14a8 8 0 0 1-16 0c0-4.5 3.5-8.6 8-14zM7.5 14.5c.2 2.7 1.7 4.6 4.5 5v-2.8c-1.2-.3-1.8-1-1.9-2.2z",
  plante: "M2 22.5C-.5 8.5 8 1 22.5 1.5 23 15 16.5 22.5 6.5 20.5L15 9.5 5 18z", animale: "M12 11c4 0 7.5 4 7.5 7.5 0 2.8-2.2 4-7.5 4s-7.5-1.2-7.5-4C4.5 15 8 11 12 11zM8.5 1.5c1.7 0 2.8 1.8 2.8 4S10.2 9.5 8.5 9.5 5.7 7.7 5.7 5.5s1.1-4 2.8-4zM15.5 1.5c1.7 0 2.8 1.8 2.8 4s-1.1 4-2.8 4-2.8-1.8-2.8-4 1.1-4 2.8-4zM2.7 7.5c1.5 0 2.6 1.5 2.6 3.4s-1.1 3.3-2.6 3.3S.2 12.8.2 10.9s1-3.4 2.5-3.4zM21.3 7.5c1.5 0 2.5 1.5 2.5 3.4s-1 3.3-2.5 3.3-2.6-1.4-2.6-3.3 1.1-3.4 2.6-3.4z",
  nume: "M2 2h20v20H2zM12 5a3.7 3.7 0 1 0 0 7.5A3.7 3.7 0 0 0 12 5zM5.5 19h13c-.5-3.3-3-5-6.5-5s-6 1.7-6.5 5z",
  back: "M16 2v20L4 12z", next: "M8 2v20l12-10z", check: "M2 12.5 5.5 9l4.5 4.5L18.5 4 22 7.5 10 20.5z", search: "M10 1.5a8.5 8.5 0 1 1-5 15.4A8.5 8.5 0 0 1 10 1.5zM10 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM15 17.5l2.5-2.5 5.5 5.5-2.5 2.5z",
  star: "M12 1l3.3 7.3 7.7.8-5.7 5.3 1.6 7.8L12 18.3 5.1 22.2l1.6-7.8L1 9.1l7.7-.8z",
  crown: "M1 5.5l5.5 5L12 2l5.5 8.5L23 5.5 20.5 18h-17zM3.5 19.5h17V22h-17z",
  abc: "M2 2h9.5v9.5H2zM12.5 2H22v9.5h-9.5zM2 12.5h9.5V22H2zM17.25 12.5 22.5 22H12z", bolt: BOLT, clock: "M12 1a11 11 0 1 1 0 22 11 11 0 0 1 0-22zM10.5 5v8l5.5 3.5 1.5-2.5-4-2.5V5z",
  friends: "M8 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zM0 21.5C0 16 3 13 8 13s8 3 8 8.5zM16.5 5a3.8 3.8 0 1 1 0 7.6 3.8 3.8 0 0 1-1.6-.35 6.4 6.4 0 0 0 .3-6.9A3.8 3.8 0 0 1 16.5 5zM17.8 21.5c0-3.3-.9-5.8-2.6-7.5 5.3-.6 8.8 2.3 8.8 7.5z",
  mail: "M1 4h22v16H1zM4.5 7v1.8L12 13.5l7.5-4.7V7L12 11.7z", plus: "M9.5 2h5v7.5H22v5h-7.5V22h-5v-7.5H2v-5h7.5z",
  gear: "M10 1h4l.6 3.2 2 .85 2.7-1.85 2.8 2.8-1.85 2.7.85 2L24 11.3v3.4l-3.1.6-.85 2 1.85 2.7-2.8 2.8-2.7-1.85-2 .85L14 23h-4l-.6-3.2-2-.85-2.7 1.85-2.8-2.8 1.85-2.7-.85-2L0 12.7V9.3l2.9-.6.85-2L1.9 4 4.7 1.2l2.7 1.85 2-.85zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  close: "M5 1.5 12 8.5 19 1.5 22.5 5 15.5 12 22.5 19 19 22.5 12 15.5 5 22.5 1.5 19 8.5 12 1.5 5z",
  exit: "M2 2h11v5h-3.5V5.5h-4v13h4V17H13v5H2zM14.5 6l7.5 6-7.5 6v-4H8v-4h6.5z",
};
export const ICON = Object.fromEntries(Object.entries(PATH).map(([id, d]) => [id, s(d)]));
