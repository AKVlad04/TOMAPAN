// Bomba: pe scenă stau cine o ține și cine tocmai a scăpat de ea; cât e la mine, tot ecranul e al meu (clasa „mea”). Fitilul se vede doar în trei trepte, cât știe și telefonul.
import { BOMB } from "../shared/knockout.js";
import { TINT } from "../art.js";
import { face, guy3d, hop } from "../guy3d.js";
import { many } from "../stats.js";
import { calm, clamp, esc, html, replay, shake } from "../ui.js";
import { WITHOUT, heart, knockoutUI } from "./knockout.js";
import { summaryOf } from "./rounds.js";

export const OPTIONS = {
  lives: { name: "Vieți", text: (v) => v, say: (v) => (v === 1 ? "o viață" : `${v} vieți`) },
  without: WITHOUT,
};
export const summary = summaryOf(OPTIONS);

const TIP = [[84.7, 24.6], [72.6, 18.6], [63, 21.8], [56.9, 30.7]]; // capătul fitilului în fiecare imagine, din randări (design/m9)
const HOLD = ["tine", "tineGrija", "tinePanica", "tinePanica"], WATCH = ["happy", "calm", "worry", "worry"];
const SLIDE = { duration: 340, easing: "cubic-bezier(.2,.9,.3,1)" }; // ca trecerea lui .actor din knockout.css
const STILL = 1200; // un eveniment mai vechi de atât (după refresh) se arată direct la final

function scene(stage) {
  const { ctx, field, dust } = stage;
  field.innerHTML = `<div class="tinta" hidden></div><img class="boom" src="/img/obj/explozie.webp" alt="" hidden><div class="bomba" hidden><span class="umfla">${TIP.map((_, i) => `<img src="/img/obj/bomba-${i}.webp" alt="" class="b${i}">`).join("")}<img class="foc3" src="/img/obj/scanteie.webp" alt=""></span></div>`;
  stage.el.insertAdjacentHTML("afterbegin", '<h2 class="gros cat3"></h2>');
  ctx.$(".bord").insertAdjacentHTML("beforeend", '<b class="tt joc3">Bomba</b><span class="vieti3"></span>');
  const cat = ctx.$(".cat3"), lives = ctx.$(".vieti3"), input = () => ctx.$(".scrie input");
  const bomb = ctx.$(".bomba"), boom = ctx.$(".boom"), fire = ctx.$(".foc3"), spots = [null, null];
  let W = 0, H = 0, w = 0, bw = 0, ground = 0, passes = -1, round = null, seen = null, level = -1, flight = null, spark = 0, told = 0, solo = false, catKey = "";

  const level3 = ({ heat, last }) => (last ? 3 : heat);
  /** Cine stă pe locul `i`; cu mai puțin de doi pe scenă, singurul stă la mijloc. */
  const alone = () => spots.filter(Boolean).length < 2;
  const xOf = (i) => (alone() || (solo && spots[i]?.id === stage.me) ? W / 2 : W * (i ? 0.74 : 0.26));
  const handsOf = (i) => ({ x: xOf(i), y: ground - w * 0.783 });
  const place = (s, i) => { s.el.style.transform = `translate(${xOf(i) - w / 2}px, ${ground - w * 0.833}px)`; };
  const settle = () => { spots.forEach((s, i) => s && place(s, i)); if (!flight) rest(); };
  const rest = () => { const i = spots.findIndex((s) => s?.id === stage.state.holder); if (i >= 0) { const { x, y } = handsOf(i); bomb.style.transform = `translate(${x}px, ${y}px)`; } };

  /** Categoria mare: cel mai mare corp cu care încape în lățime și în `room`. */
  const fitCat = (room) => {
    const text = stage.infoOf(stage.state.categories[0]).label, key = `${text} ${W} ${room}`;
    if (key === catKey) return;
    catKey = key;
    cat.textContent = text;
    let px = 66;
    do cat.style.fontSize = `${px}px`; while ((px -= 2) >= 18 && (cat.scrollWidth > cat.clientWidth || cat.offsetHeight > room));
  };
  const fit = (width, height) => {
    const was = w, wasB = bw;
    W = width;
    H = height;
    if (solo) {
      fitCat(clamp(H * 0.28, 40, 150));
      // Ce rămâne sub categorie e al personajului; el și bomba se micșorează primii.
      const room = Math.max(0, H - cat.offsetTop - cat.offsetHeight - W * 0.03);
      w = Math.min(W * 0.8, room / 1.4);
      bw = Math.min(w * 1.02, Math.max(w * 0.62, (room - w * 0.8) / 1.12));
      ground = H + w * 0.01 - Math.max(0, room - w * 0.76 - bw * 1.1) / 2;
    } else {
      w = Math.min(W * 0.54, (H - 24) / 1.5, 260);
      // Unde e loc, bomba crește până iese mai mare decât cel care o ține.
      bw = Math.min(w * 1.02, Math.max(w * 0.72, (H - 60 - w * 0.8) / 1.3));
      ground = H - 24 - Math.max(0, (H - 60 - w * 0.8 - bw * 1.1) * 0.35);
    }
    field.style.setProperty("--w", `${w}px`);
    bomb.style.setProperty("--bw", `${bw}px`);
    settle();
    // O schimbare mare (tastatura, bomba la mine) se vede ca o creștere, nu ca un salt.
    if (calm || !was || !w || Math.abs(was / w - 1) < 0.08) return;
    for (const s of spots) s?.g.animate({ scale: [was / w, 1] }, SLIDE);
    bomb.firstChild.animate({ scale: [wasB / bw, 1] }, SLIDE);
  };
  /** Intră și iese din scena „mea”, după stare: abia când bomba a ajuns în mâini, până pleacă din ele. */
  const look = (now) => {
    const { state } = stage, mine = state.phase === "playing" && state.holder === stage.me && now >= state.startedAt && !flight && round === state.seq && passes === state.passes;
    if (mine === solo) return;
    const before = bomb.style.transform, n = stage.playerOf(stage.me)?.lives ?? 0;
    solo = mine;
    if (solo) lives.innerHTML = `Viețile tale<span role="img" aria-label="${n}">${heart().repeat(n)}${heart("dusa").repeat(Math.max(0, state.settings.lives - n))}</span>`;
    ctx.el.classList.toggle("mea", solo);
    fit(stage.el.clientWidth, stage.el.clientHeight);
    if (solo && before && !calm) bomb.animate({ transform: [before, bomb.style.transform] }, SLIDE);
  };
  // Răspunsul se scrie doar la rândul tău; câmpul rămâne focalizat, ca tastatura să nu se închidă.
  ctx.on("input", ".scrie input", (el) => { const { state } = stage; if (state.phase !== "playing" || state.holder !== stage.me || stage.serverNow() < state.startedAt) el.value = ""; });
  ctx.on("mousedown", ".rand3", (_, e) => e.preventDefault()); // o atingere pe răspunsurile folosite n-ar trebui să închidă tastatura

  const put = (i, id, enter) => {
    const old = spots[i], p = stage.playerOf(id);
    if (old) { old.el.classList.add("pleaca"); ctx.after(320, () => old.el.remove()); }
    if (!id || !p) return void (spots[i] = null);
    const el = html(`<div class="actor${enter ? " intra" : ""}" style="--c:${TINT[p.char]}">${guy3d(p.char, "happy", { size: "mid" })}<b class="pl"><span>${id === stage.me ? "Tu" : esc(p.name)}</span><i>${heart().repeat(p.lives)}</i></b></div>`);
    field.prepend(el);
    spots[i] = { id, el, g: el.querySelector(".g") };
  };
  const mood = () => {
    const { holder, phase } = stage.state, k = level3(stage.state);
    if (phase !== "playing") return;
    for (const s of spots) {
      if (!s) continue;
      const held = s.id === holder;
      if (!(held && flight)) face(s.g, held ? HOLD[k] : WATCH[k]);
      s.g.classList.toggle("tremura", held && k >= 2);
      s.el.classList.toggle("activ", held);
    }
    bomb.dataset.k = k;
    fire.style.left = `${TIP[k][0]}%`;
    fire.style.top = `${TIP[k][1]}%`;
    stage.el.dataset.k = k;
    if (level !== k) { if (level >= 0 && k > level) { shake(bomb); for (const g of ctx.$$(".tribuna .g")) if (!g.busy) face(g, WATCH[k]); } level = k; }
  };

  /** Drumul prin aer: o parabolă până în mâinile celuilalt; pornește cu cât a întârziat mesajul. */
  function fly(from, to, elapsed, a = handsOf(from)) {
    const z = handsOf(to), top = Math.min(a.y, z.y) - Math.min(H * 0.22, bw * 0.8), steps = 14;
    const at = (k) => ({ x: a.x + (z.x - a.x) * k, y: (1 - k) ** 2 * a.y + 2 * k * (1 - k) * (2 * top - (a.y + z.y) / 2) + k * k * z.y });
    const spin = Math.sign(z.x - a.x || 1) * 360;
    flight = bomb.animate(Array.from({ length: steps + 1 }, (_, i) => { const k = i / steps, p = at(k); return { transform: `translate(${p.x}px, ${p.y}px) rotate(${spin * k}deg)` }; }), { duration: BOMB.flight });
    flight.currentTime = clamp(elapsed, 0, BOMB.flight);
    flight.onfinish = () => {
      flight = null;
      rest();
      replay(bomb.firstChild, "prinsa");
      const s = spots[to];
      if (s) { hop(s.g); mood(); }
      if (stage.state.holder === stage.me && stage.state.phase === "playing") mineNow();
    };
  }
  const mineNow = () => { if (told === `${round} ${passes}`) return; told = `${round} ${passes}`; stage.shout("E la tine", "", 1100, "tau"); };

  function explode({ id, left, out, at }) {
    const i = Math.max(0, spots.findIndex((s) => s?.id === id)), s = spots[i], late = stage.serverNow() - at > STILL, { x, y } = handsOf(i);
    bomb.hidden = true;
    if (s) {
      s.g.classList.remove("tremura");
      face(s.g, "funingine");
      s.g.insertAdjacentHTML("beforeend", `<span class="fumega">${'<img src="/img/obj/fum.webp" alt="">'.repeat(3)}</span>`);
      const last = s.el.querySelectorAll(".pl img")[left];
      if (last) { if (late) last.remove(); else { last.classList.add("rupta"); ctx.after(1500, () => last.remove()); } }
    }
    if (!late) {
      boom.hidden = false;
      boom.style.cssText = `left:${x}px;top:${y - bw * 0.4}px;width:${Math.min(W, H) * 1.15}px`;
      replay(boom, "acum");
      ctx.after(900, () => { boom.hidden = true; });
      shake(stage.el, true);
      replay(stage.el, "flash");
      const from = { x, y: y - bw * 0.4 };
      dust.burst({ ...from, n: 46, colors: ["#ffd21a", "#ff8a1a", "#fff", "#ff3b1a"], speed: [160, 640], size: [3, 8], gravity: 420, life: [0.5, 1.2], kind: "foc" });
      dust.burst({ ...from, n: 11, colors: ["#2b2729", "#4a4145"], speed: [30, 170], size: [12, 26], gravity: -40, life: [0.9, 1.8], kind: "fum" });
      dust.burst({ ...from, n: 16, colors: ["#0c0c0a", "#ffd21a"], speed: [260, 620], size: [5, 10], gravity: 900, life: [0.9, 1.5], kind: "bit" });
      for (const o of [spots[1 - i]?.g, ...ctx.$$(".tribuna .g")]) if (o && !o.busy) { face(o, "shout"); hop(o); ctx.after(1500, () => face(o, "worry")); }
    }
    ctx.after(late ? 0 : 500, () => stage.shout("Bum!", out.length ? stage.does(id, "iese din joc", "Ai ieșit din joc") : stage.does(id, "pierde o viață", "Ai pierdut o viață"), 3400));
    if (out.length && s) ctx.after(late ? 0 : 2700, () => s.el.classList.add("cade3"));
  }
  function defused({ id }) {
    const i = Math.max(0, spots.findIndex((s) => s?.id === id)), s = spots[i], { x, y } = handsOf(i);
    bomb.classList.add("stinsa");
    dust.burst({ x, y: y - bw * 0.8, n: 14, colors: ["#fff", "#d8d4c8"], speed: [20, 110], size: [7, 16], gravity: -60, life: [0.7, 1.4], kind: "fum" });
    if (s) { s.g.classList.remove("tremura"); face(s.g, "tine"); hop(s.g); }
    for (const o of ctx.$$(".tribuna .g")) if (!o.busy) face(o, "clapA", 1200);
    stage.shout("Dezamorsată", stage.does(id, "scapă în ultima clipă", "Ai scăpat în ultima clipă"), 2400);
  }

  return {
    fit,
    update() {
      const { state } = stage, { holder, players, alive } = state, first = round === null, late = stage.serverNow() - state.since > 0;
      const hands = solo ? handsOf(spots.findIndex((s) => s?.id === stage.me)) : undefined; // de aici pleacă bomba când scena se strânge la loc
      look(stage.serverNow());
      if (holder !== stage.me && input()?.value) input().value = "";
      if (round !== state.seq) {
        round = state.seq;
        passes = state.passes;
        level = -1;
        flight?.cancel();
        flight = null;
        seen = null;
        bomb.hidden = false;
        bomb.classList.remove("stinsa");
        // În doi, amândoi stau pe scenă tot timpul, mereu pe aceleași locuri.
        const duel = alive.length === 2 && [...alive].sort((a, b) => players.findIndex((p) => p.id === a) - players.findIndex((p) => p.id === b));
        put(0, duel ? duel[0] : holder, !first);
        put(1, duel ? duel[1] : null);
        settle();
        if (!late && !calm) replay(bomb.firstChild, "vine");
      } else if (passes !== state.passes) {
        passes = state.passes;
        const from = Math.max(0, spots.findIndex((s) => s && s.id !== holder && s.el.classList.contains("activ"))), thrower = spots[from];
        if (!spots.some((s) => s?.id === holder)) put(1 - from, holder, true);
        const to = spots.findIndex((s) => s?.id === holder), used = state.used[state.used.length - 1];
        settle();
        if (thrower && used?.by === thrower.id) { stage.ticket(thrower.el, used.name); face(thrower.g, "win", 1100); hop(thrower.g); thrower.g.classList.remove("tremura"); }
        if (spots[to]) face(spots[to].g, "panica");
        if (to >= 0 && to !== from && !calm) fly(from, to, stage.serverNow() - (state.since - BOMB.flight), hands);
        else rest();
      }
      mood();
      if (calm && holder === stage.me && state.phase === "playing") mineNow();
      if (state.event && seen !== state.event.at) {
        seen = state.event.at;
        flight?.finish();
        if (state.event.kind === "boom") explode(state.event);
        else if (state.event.kind === "safe") defused(state.event);
      }
    },
    frame(now, dt) {
      const { state } = stage;
      look(now);
      if (!told && state.holder === stage.me && state.phase === "playing" && now >= state.startedAt) mineNow();
      if (state.phase !== "playing" || calm || bomb.hidden) return;
      // Scânteile ies din capătul fitilului, tot mai dese.
      spark += dt * [16, 26, 40, 60][level3(state)];
      if (spark < 1) return;
      const a = fire.getBoundingClientRect(), z = stage.el.getBoundingClientRect(), n = Math.floor(spark);
      spark -= n;
      dust.burst({ x: a.left + a.width / 2 - z.left, y: a.top + a.height / 2 - z.top, n, colors: ["#fff6cf", "#ffd21a", "#ffb01a"], speed: [40, 190], angle: [-1.1, 1.3], size: [1.4, 3.6], gravity: 360, life: [0.25, 0.7], kind: "foc" });
    },
    slip(id) { const s = spots.find((x) => x?.id === id); if (s) { shake(s.el); face(s.g, "tinePanica", 500); } },
  };
}

export const create = (kit) => knockoutUI(kit, {
  color: () => "#ff3b30",
  scene,
  everyone: true,
  tag: (p) => `<i>${heart()}${p.lives}</i>`,
  turn: ({ holder }, me, t) => ({ mine: holder === me, hint: holder === me ? "Scrie și pasează" : `Bomba e la ${t?.called(holder)}` }),
  strip: ({ used }) => (used.length ? `<span>Folosite</span><ul class="spuse">${[...used].reverse().map((u) => `<li>${esc(u.name)}</li>`).join("")}</ul>` : ""),
  score: (n) => (n === 1 ? "a pasat bomba o dată" : n ? `a pasat bomba de ${many(n, "", "ori")}` : "n-a pasat bomba"),
});
