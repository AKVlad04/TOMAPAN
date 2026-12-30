// Lanț: fiecare răspuns e o verigă, iar ultima lui literă trece pe tabla de la capăt. Pe scenă stau cine e la rând și cine urmează.
import { CHAIN_FIELDS } from "../shared/knockout.js";
import { TINT } from "../art.js";
import { face, guy3d, hop } from "../guy3d.js";
import { many } from "../stats.js";
import { calm, clamp, esc, html, replay, shake } from "../ui.js";
import { heart, knockoutUI, withoutOf } from "./knockout.js";
import { summaryOf } from "./rounds.js";

export const OPTIONS = { without: withoutOf(CHAIN_FIELDS) };
export const summary = summaryOf(OPTIONS);

const STILL = 1200; // un eveniment mai vechi de atât (după refresh) se arată direct la final
const KEEP = 5; // câte verigi rămân în pagină; celelalte sunt ieșite din ecran și în lista de jos

/** Răspunsul, cu litera care trece mai departe la vedere. */
function marked(word) {
  const all = [...word], at = all.findLastIndex((c) => /[a-z]/i.test(c.normalize("NFD")[0]));
  return `${esc(all.slice(0, at).join(""))}<em>${esc(all[at])}</em>${esc(all.slice(at + 1).join(""))}`;
}

function scene(stage) {
  const { ctx, field, dust } = stage;
  field.innerHTML = '<div class="lant4"><div class="sina4"></div><b class="tabla4 tt" aria-hidden="true"></b></div>';
  const chain = ctx.$(".lant4"), track = ctx.$(".sina4"), tile = ctx.$(".tabla4"), cast = new Map(), links = new Map();
  let W = 0, H = 0, w = 0, round = null, count = 0, seen = null, mood = "";

  /** Veriga `i`; cele dinaintea primului răspuns sunt goale, ca lanțul să vină din afara ecranului. */
  const link = (i, word) => {
    const el = html(`<div class="za4" style="--i:${i}"><img src="/img/obj/veriga-cant.webp" alt="" class="cant"><img src="/img/obj/veriga.webp" alt="" class="fata4">${word ? `<b style="--n:${Math.max(5, word.length)}"><span>${marked(word)}</span></b>` : ""}</div>`);
    track.append(el);
    links.set(i, el);
    return el;
  };
  const pull = (n) => { count = n; track.style.setProperty("--n", n); for (const [i, el] of links) if (i < n - KEEP) { el.remove(); links.delete(i); } };
  const place = () => {
    for (const [id, s] of cast) {
      const now = id === stage.state.turn, k = now ? 1 : 0.66, duo = cast.size > 1;
      s.el.style.transform = `translate(${W * (now ? (duo ? 0.37 : 0.5) : 0.82) - w / 2}px, ${H - 40 - w * 0.75}px) scale(${k})`;
      s.el.classList.toggle("activ", now);
    }
  };
  const nextOf = ({ players, alive, turn }) => { const ids = players.map((p) => p.id), at = ids.indexOf(turn); return ids.map((_, k) => ids[(at + 1 + k) % ids.length]).find((id) => alive.includes(id) && id !== turn); };
  const people = () => {
    const { state } = stage, want = [state.turn, nextOf(state)].filter(Boolean);
    for (const [id, s] of cast) if (!want.includes(id)) { s.el.classList.add("pleaca"); ctx.after(320, () => s.el.remove()); cast.delete(id); }
    for (const id of want) {
      const p = stage.playerOf(id);
      if (!p) continue;
      if (!cast.has(id)) {
        const el = html(`<div class="actor intra" style="--c:${TINT[p.char]}">${guy3d(p.char, "happy", { size: "mid" })}<b class="pl"><span>${id === stage.me ? "Tu" : esc(p.name)}</span><i></i></b></div>`);
        field.append(el);
        cast.set(id, { el, g: el.querySelector(".g"), lives: null });
      }
      const s = cast.get(id);
      if (s.lives !== p.lives) { s.lives = p.lives; s.el.querySelector(".pl i").innerHTML = heart().repeat(p.lives); }
      s.el.classList.toggle("dus", !p.online);
    }
    place();
  };
  const spot = (el) => { const a = el.getBoundingClientRect(), z = stage.el.getBoundingClientRect(); return { x: a.left + a.width / 2 - z.left, y: a.top + a.height / 2 - z.top }; };

  function snap({ id, left, out, at, n }) {
    const s = cast.get(id), late = stage.serverNow() - at > STILL, last = links.get(count - 1);
    if (last) last.querySelector(".fata4").src = "/img/obj/veriga-rupta.webp";
    chain.classList.add("rupt4");
    if (s) {
      face(s.g, out.length ? "trist" : "tinePanica");
      const lost = s.el.querySelectorAll(".pl img")[left];
      if (lost) { if (late) lost.remove(); else { lost.classList.add("rupta"); ctx.after(1500, () => lost.remove()); } }
    }
    if (!late) {
      shake(stage.el, true);
      if (last) dust.burst({ ...spot(last), n: 30, colors: ["#fff", "#c9d4e6", "#ffd21a"], speed: [140, 560], size: [3, 8], gravity: 760, life: [0.5, 1.2], kind: "foc" });
      for (const g of ctx.$$(".tribuna .g")) if (!g.busy) face(g, "shout", 1400);
    }
    const long = n ? `Lanț de ${many(n, "o verigă", "verigi")}. ` : "";
    ctx.after(late ? 0 : 950, () => stage.shout("S-a rupt!", long + (out.length ? stage.does(id, "iese din joc", "Ai ieșit din joc") : stage.does(id, "pierde o viață", "Ai pierdut o viață")), 3400));
    if (out.length && s) ctx.after(late ? 0 : 2600, () => s.el.classList.add("cade3"));
  }

  // Se scrie doar la rândul tău; câmpul rămâne focalizat, ca tastatura să nu se închidă.
  ctx.on("input", ".scrie input", (el) => { const { state } = stage; if (state.phase !== "playing" || state.turn !== stage.me || stage.serverNow() < state.startedAt) el.value = ""; });
  ctx.on("mousedown", ".rand3", (_, e) => e.preventDefault());

  return {
    fit(width, height) {
      [W, H] = [width, height];
      const high = clamp(H * 0.36, 58, 170), lw = Math.min(W * 0.44, high * 1.36);
      chain.style.cssText = `--lw:${lw}px;top:${Math.min(H * 0.05 + 12, 34) + lw * 0.1}px`;
      w = Math.max(40, Math.min(W * 0.5, (H - high - 62) / 0.72, 230));
      field.style.setProperty("--w", `${w}px`);
      place();
    },
    update(before) {
      const { state } = stage, { used, turn, letter } = state, input = ctx.$(".scrie input");
      if (before && turn !== stage.me && input?.value) input.value = "";
      if (round !== state.seq) {
        round = state.seq;
        seen = null;
        chain.classList.remove("rupt4");
        links.clear();
        track.innerHTML = "";
        for (let i = Math.max(-3, used.length - KEEP); i < used.length; i++) link(i, used[i]?.name);
        pull(used.length);
      } else if (used.length > count) {
        const by = used.at(-1).by, s = cast.get(by);
        for (let i = count; i < used.length; i++) { const el = link(i, used[i].name); if (!calm) el.classList.add("noua"); }
        pull(used.length);
        if (s) { hop(s.g); face(s.g, "win", 900); }
        ctx.after(260, () => { const last = links.get(count - 1); if (last) dust.burst({ ...spot(last), n: 12, colors: ["#fff", "#ffd21a"], speed: [70, 260], size: [2, 5], gravity: 420, life: [0.3, 0.7], kind: "foc" }); });
      }
      if (tile.textContent !== letter) { tile.textContent = letter; if (before) replay(tile, "noua"); }
      if (state.phase === "playing") people();
      for (const d of ctx.$$(".tribuna [data-s]")) d.classList.toggle("la-rand", state.phase === "playing" && d.dataset.s === turn);
      if (state.event && seen !== state.event.at) {
        seen = state.event.at;
        if (!cast.size) people();
        if (state.event.kind === "rupt") snap(state.event);
        else if (state.event.kind === "capat") {
          for (const s of cast.values()) { face(s.g, "win"); hop(s.g); }
          stage.shout("Capăt de lanț", `Nimic nou nu mai începe cu ${state.event.letter}. Nu pierde nimeni`, 3300);
        }
      }
    },
    frame(now) {
      const { state } = stage, live = state.phase === "playing" && now >= state.startedAt, left = live ? 1 - (now - state.startedAt) / state.limit : 1, k = left < 0.3 ? 2 : left < 0.55 ? 1 : 0, key = `${state.turn} ${k} ${live}`;
      if (mood === key || state.phase !== "playing") return;
      mood = key;
      chain.classList.toggle("tremura4", live && k === 2);
      for (const [id, s] of cast) { const active = id === state.turn; face(s.g, active ? ["tine", "tineGrija", "tinePanica"][k] : "calm"); s.g.classList.toggle("tremura", active && k === 2); }
    },
    slip(id) { const s = cast.get(id); if (s) { shake(s.el.firstChild); face(s.g, "tinePanica", 500); } },
  };
}

export const create = (kit) => knockoutUI(kit, {
  color: ({ turn, phase }) => (phase === "playing" && turn === kit.self()?.id ? "#ffd21a" : "#ff6a1a"),
  scene,
  everyone: true,
  tag: (p) => `<i>${heart()}${p.lives}</i>`,
  turn: ({ turn, letter }, me, t) => ({ mine: turn === me, hint: turn === me ? `Începe cu ${letter}` : `Răspunde ${t?.called(turn)}` }),
  strip: ({ used }) => (used.length ? `<ul class="spuse lunga">${[...used].reverse().map((u) => `<li>${esc(u.name)}</li>`).join("")}</ul>` : ""),
  score: (n) => (n ? many(n, "o verigă", "verigi") : "nicio verigă"),
});
