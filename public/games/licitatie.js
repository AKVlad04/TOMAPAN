// Licitația: palete cu oferta, ciocănelul, prezicerile secrete, apoi licitantul singur în mijloc, cu contorul lui. Etapele vin de la server.
import { AUCTION } from "../shared/knockout.js";
import { TINT } from "../art.js";
import { face, guy3d, hop } from "../guy3d.js";
import { many } from "../stats.js";
import { calm, clamp, esc, html, replay, shake } from "../ui.js";
import { WITHOUT, knockoutUI } from "./knockout.js";
import { RULE, summaryOf } from "./rounds.js";

export const OPTIONS = { without: WITHOUT, rounds: RULE.rounds };
export const summary = summaryOf(OPTIONS);

const STILL = 1500;
const HITS = [350, 1150, 2000]; // loviturile ciocănelului, în ms de la adjudecare
const signed = (n) => (n < 0 ? `−${-n}` : `+${n}`);
const minus = (n) => (n < 0 ? `−${-n}` : String(n));
const points = (n) => `${minus(n)} ${Math.abs(n) === 1 ? "punct" : Math.abs(n) % 100 > 0 && Math.abs(n) % 100 < 20 || !n ? "puncte" : "de puncte"}`;
const answers = (n) => many(n, "un răspuns", "răspunsuri");

function scene(stage) {
  const { ctx, field, dust } = stage;
  field.innerHTML = '<div class="oferta4"><small></small><b class="gros"></b><span class="tt"></span></div><div class="ciocan4" aria-hidden="true"><img src="/img/obj/postament.webp" alt=""><img src="/img/obj/ciocanel.webp" alt="" class="lovitura"></div>';
  const offer = ctx.$(".oferta4"), [what, big, who] = offer.children, gavel = ctx.$(".ciocan4"), cast = new Map();
  let W = 0, H = 0, w = 0, round = null, step = null, seen = null, revealed = false, told = "", hits = 0;

  const over = () => stage.state.phase === "outcome";
  /** Cine stă singur în față: licitantul, de la preziceri până la final. */
  const star = () => { const { state } = stage; return state.bidder && (["preziceri", "proba"].includes(state.stage) || (over() && state.event?.kind === "gata")) ? state.bidder : null; };
  const alone = () => stage.state.stage === "proba" && !over();

  const people = () => {
    const { state } = stage;
    for (const [id, s] of cast) if (!state.alive.includes(id)) { s.el.classList.add("pleaca"); ctx.after(320, () => s.el.remove()); cast.delete(id); }
    for (const id of state.alive) {
      const p = stage.playerOf(id);
      if (!p) continue;
      if (!cast.has(id)) {
        const el = html(`<div class="actor licitant" style="--c:${TINT[p.char]}">${guy3d(p.char, "happy", { size: "mid" })}<span class="paleta4" hidden><img src="/img/obj/paleta.webp" alt=""><b></b></span><b class="pl"><span>${id === stage.me ? "Tu" : esc(p.name)}</span><i></i></b></div>`);
        field.append(el);
        cast.set(id, { el, g: el.querySelector(".g"), paddle: el.querySelector(".paleta4"), tag: el.querySelector(".pl i"), shown: null });
      }
      const s = cast.get(id);
      s.el.classList.toggle("dus", !p.online);
      if (!over() || revealed) s.tag.textContent = minus(p.score);
    }
  };
  /** Paleta ridicată cu `text`, sau coborâtă. */
  const paddle = (s, text, cls = "") => {
    const key = `${text}${cls}`;
    if (s.shown === key) return;
    const fresh = s.shown !== null;
    s.shown = key;
    s.paddle.hidden = text == null;
    s.paddle.className = `paleta4 ${cls}`;
    s.paddle.lastChild.textContent = text ?? "";
    s.paddle.style.setProperty("--l", Math.max(2, String(text ?? "").length));
    if (text != null && fresh) { replay(s.paddle, "sus4"); hop(s.g); }
  };
  const lineup = () => {
    const { state } = stage, main = star();
    for (const [id, s] of cast) {
      const turn = state.stage === "oferte" && state.turn === id && !over(), out = state.stage === "oferte" && !state.running.includes(id) && !over();
      s.el.classList.toggle("activ", turn);
      s.el.classList.toggle("pas4", out);
      s.el.classList.toggle("ascuns4", alone() && id !== main);
      if (id === main) { paddle(s, null); if (!over()) face(s.g, "happy"); continue; }
      if (over() && state.event.kind === "gata") {
        const yes = state.event.guesses[id];
        if (yes === undefined) { paddle(s, null); face(s.g, "calm"); }
        else if (revealed) { paddle(s, yes ? "Da" : "Nu", yes ? "da4" : "nu4"); face(s.g, yes === state.event.ok ? "waveA" : "trist"); }
        else { paddle(s, "?"); face(s.g, "waveA"); }
        continue;
      }
      if (state.stage === "preziceri") { const done = state.guessed.includes(id); paddle(s, done ? "?" : null); face(s.g, done ? "waveA" : "calm"); continue; }
      const bid = state.bids[id];
      paddle(s, out ? null : bid ?? null, bid && id === state.bidder ? "prima4" : "");
      face(s.g, out ? "calm" : bid ? "waveA" : turn ? "shout" : "happy");
    }
  };
  const place = () => {
    if (!H) return;
    const main = star(), ids = stage.state.players.map((p) => p.id).filter((id) => cast.has(id) && id !== main), n = ids.length, top = main ? (alone() ? 0 : H * 0.55) : Math.max(54, H * 0.24), room = H - top - 20;
    // Fiecare rând are deasupra loc de palete și dedesubt de nume.
    const [size, rows] = [1, 2, 3].map((r) => [Math.min((W - 8) / Math.ceil(Math.max(1, n) / r) / 1.2, (room / r - 24) / 1.02, 170), r]).sort((a, b) => b[0] - a[0])[0], per = Math.ceil(n / rows);
    // Cu tastatura deschisă nu încap unul sub altul: contorul stă lângă licitant. Singur pe scenă, mărimea lui e mărimea scenei.
    const side = alone() && H < 300, floor = alone() ? H - 14 : H * 0.55 - 4, head = side ? 4 : clamp(H * 0.2, 44, 130), big = Math.max(40, Math.min(W * (side ? 0.46 : 0.56), (floor - head - 30) / 0.68, 250));
    w = alone() ? big : Math.max(34, size);
    field.style.setProperty("--w", `${w}px`);
    ids.forEach((id, k) => {
      const r = Math.floor(k / per), inRow = r === rows - 1 ? n - per * r : per, cell = Math.min(W / inRow, w * 1.35), x = W / 2 + ((k % per) - (inRow - 1) / 2) * cell - w * 0.09, y = top + (room / rows) * (r + 1) - w * 0.76 - 26;
      cast.get(id).el.style.setProperty("--k", 1);
      cast.get(id).el.style.transform = `translate(${x - w / 2}px, ${y}px)`;
    });
    const s = cast.get(main);
    if (!s) offer.classList.remove("lateral4");
    else {
      const k = big / w;
      offer.classList.toggle("lateral4", side);
      s.el.style.transform = `translate(${W * (side ? 0.76 : 0.5) - w / 2}px, ${floor - 26 - big * 0.76}px) scale(${k})`;
      s.el.style.setProperty("--k", k);
    }
  };
  /** Oferta sau contorul, sus. */
  const board = () => {
    const { state } = stage, { bid, bidder, used } = state, trial = star(), count = used.length;
    offer.classList.toggle("contor4", Boolean(trial) && state.stage !== "preziceri");
    offer.classList.toggle("vandut4", state.stage === "adjudecat");
    gavel.classList.toggle("ascuns4", Boolean(trial));
    const text = trial && state.stage !== "preziceri" ? `${count}/${bid}` : bid ? String(bid) : "?";
    what.textContent = trial ? (state.stage === "preziceri" ? "A promis" : "") : bid ? "Oferta" : "Cine începe?";
    who.textContent = trial ? "" : bidder ? stage.called(bidder) : "";
    if (big.textContent === text) return;
    const moved = big.textContent;
    big.textContent = text;
    if (moved) replay(big, "bum");
  };
  const at = (id, up = 0.4) => { const a = cast.get(id)?.g.getBoundingClientRect(), z = stage.el.getBoundingClientRect(); return a ? { x: a.left + a.width / 2 - z.left, y: a.top + a.height * up - z.top } : { x: W / 2, y: H / 2 }; };

  function done(event) {
    const { id, ok, bid, got, gain, guesses } = event, late = stage.serverNow() - event.at > STILL, s = cast.get(id);
    if (s) { face(s.g, ok ? "waveA" : "trist"); if (!late) { if (ok) hop(s.g); else shake(s.el.firstChild); } }
    stage.shout(ok ? "Reușit!" : "N-a ieșit", ok ? `${stage.called(id)}: ${signed(gain[id])}` : `${got} din ${bid}. ${stage.called(id)}: ${signed(gain[id])}`, 2900, ok ? "tau" : "");
    ctx.el.classList.toggle("ratat4", !ok);
    const party = () => { for (const x of [0.06, 0.94]) dust.burst({ x: W * x, y: H * 0.8, n: 40, colors: ["#7a4dff", "#ffd21a", "#fff", "#ff6a1a"], speed: [260, 700], angle: [-Math.PI / 2 - (x - 0.5) * 1.1, 0.5], size: [6, 13], gravity: 600, life: [1.4, 2.4], kind: "bit" }); };
    if (!late) { if (ok) { party(); ctx.after(900, party); } else { shake(stage.el, true); dust.burst({ ...at(id), n: 16, colors: ["#2b2729", "#4a4145", "#8b8590"], speed: [30, 160], size: [12, 26], gravity: -30, life: [0.9, 1.8], kind: "fum" }); } }
    // Prezicerile se întorc după ce s-a văzut rezultatul.
    ctx.after(late ? 0 : 3000, () => {
      revealed = true;
      people();
      lineup();
      for (const [who, n] of Object.entries(gain)) {
        const c = cast.get(who);
        if (!c || (who !== id && !(who in guesses))) continue;
        c.el.append(html(`<b class="plus4 ${n < 0 ? "minus4" : ""}">${n ? signed(n) : "0"}</b>`));
        if (n > 0) hop(c.g);
      }
      const right = Object.values(guesses).filter((x) => x === ok).length, mine = guesses[stage.me];
      if (Object.keys(guesses).length) stage.shout(mine === undefined ? "Prezicerile" : mine === ok ? "Ai ghicit!" : "N-ai ghicit", mine === ok ? signed(AUCTION.right) : `${right} din ${Object.keys(guesses).length} au prezis bine`, 2600, mine === ok ? "tau" : "");
    });
  }

  ctx.on("click", "[data-bid]", (b) => stage.send("bid", { n: Number(b.dataset.bid) }));
  ctx.on("click", "[data-pass]", () => stage.send("pass"));
  ctx.on("click", "[data-yes]", (b) => stage.send("guess", { yes: b.dataset.yes === "1" }));
  ctx.on("submit", ".oferta5", (f) => {
    const field = f.querySelector("input"), n = Number(field.value), { bid, cap } = stage.state;
    if (Number.isInteger(n) && n > bid && n <= cap) return stage.send("bid", { n });
    shake(f);
    stage.note(n > cap ? `La categoria asta se poate oferi cel mult ${cap}.` : `Oferta trebuie să fie mai mare decât ${bid}.`);
    field.select();
  });

  return {
    fit(width, height) { [W, H] = [width, height]; place(); },
    update(before) {
      const { state } = stage;
      if (round !== state.seq) {
        round = state.seq;
        [step, seen, revealed, hits] = [null, null, false, 0];
        ctx.el.classList.remove("ratat4");
        for (const p of ctx.$$(".plus4")) p.remove();
      }
      if (step !== state.stage) { step = state.stage; hits = 0; }
      people();
      lineup();
      board();
      place();
      if (state.stage === "proba" && !over() && before?.seq === state.seq && state.used.length > before.used.length) {
        const s = cast.get(state.bidder);
        if (s) { hop(s.g); face(s.g, "win", 700); }
        dust.burst({ ...at(state.bidder, 0), n: 14, colors: ["#fff", "#7a4dff", "#ffd21a"], speed: [90, 320], size: [3, 7], gravity: 420, life: [0.4, 0.9], kind: "foc" });
      }
      if (!state.event || seen === state.event.at) return;
      seen = state.event.at;
      if (state.event.kind === "gata") return done(state.event);
      if (state.event.kind === "nimeni") stage.shout("Nicio ofertă", state.event.over ? "Trecem la runda următoare" : "Alegem altă categorie", 2400);
      else stage.shout("Licitație oprită", `${stage.called(state.event.id)} a plecat`, 2400);
    },
    frame(now) {
      const { state } = stage;
      if (state.phase !== "playing") return;
      const mine = `${state.seq} ${state.turn} ${state.bid}`;
      if (state.stage === "oferte" && state.turn === stage.me && now >= state.startedAt && told !== mine) { told = mine; if (state.running.length > 1 || !state.bid) stage.shout("Rândul tău", "", 800, "tau"); }
      if (state.stage !== "adjudecat") return;
      const since = now - state.startedAt;
      while (hits < HITS.length && since >= HITS[hits]) {
        const last = ++hits === HITS.length, late = since - HITS[hits - 1] > 500;
        if (late && !last) continue;
        replay(gavel, "bate4");
        if (!calm) ctx.after(130, () => { const a = gavel.firstChild.getBoundingClientRect(), z = stage.el.getBoundingClientRect(); dust.burst({ x: a.left + a.width / 2 - z.left, y: a.top - z.top, n: last ? 26 : 10, colors: ["#fff", "#ffd21a"], speed: [80, last ? 460 : 240], angle: [-Math.PI / 2, 1.4], size: [3, 7], gravity: 500, life: [0.4, 0.9], kind: "foc" }); });
        if (last) shake(stage.el, true);
        what.textContent = ["O dată", "De două ori", "Oferta"][hits - 1];
        if (last) stage.shout("Adjudecat!", `${stage.does(state.bidder, "promite", "Ai promis")} ${answers(state.bid)}`, 1500);
      }
    },
    slip(id) { const s = cast.get(id); if (s && !calm) shake(s.el.firstChild); },
  };
}

const wait = (text) => `<p class="astept4">${esc(text)}</p>`;
/** Butoanele de licitat și de prezis; în rest, ce se așteaptă. */
function panel(state, me, t) {
  const { stage, phase, bid, bidder, cap, turn, running, guess, settings, done } = state;
  if (phase === "outcome") return wait(`Runda ${state.round} din ${settings.rounds}`);
  if (stage === "adjudecat") return wait(`${t.does(bidder, "are", "Ai")} de dat ${answers(bid)}`);
  if (stage === "preziceri") {
    if (bidder === me) return wait("Ceilalți prezic dacă reușești. Urmează două minute de scris");
    if (guess != null) return wait(`Ai prezis că ${guess ? "reușește" : "nu reușește"}. Așteptăm ceilalți`);
    return `<div class="prezic4" role="group" aria-label="Reușește?"><button type="button" data-yes="1">Reușește</button><button type="button" data-yes="0">Nu reușește</button></div>`;
  }
  if (turn !== me) return wait(running.includes(me) ? `Licitează ${t.called(turn)}` : "Ai spus Pas. Vezi cine câștigă");
  return `<form class="oferta5" autocomplete="off"><div>${[1, 2, 5].map((k) => `<button type="button" data-bid="${bid + k}"${bid + k > cap ? " disabled" : ""}>+${k}<small>${bid + k}</small></button>`).join("")}</div><div><input inputmode="numeric" pattern="[0-9]*" maxlength="2" placeholder="Altă ofertă" aria-label="Altă ofertă" enterkeyhint="send"><button class="ofera4">Oferă</button><button type="button" class="pas5" data-pass>Pas</button></div></form>`;
}

export const create = (kit) => knockoutUI(kit, {
  color: () => "#c6ff1a",
  scene,
  fast: true,
  panel,
  hands: (state, me) => (state.phase !== "playing" || state.stage !== "proba" ? (state.alive.includes(me) ? "panou" : "reactii") : state.bidder === me ? "scrie" : "reactii"),
  watches: (state, p) => state.phase === "playing" && state.stage === "proba" && p.id !== state.bidder,
  tag: (p) => `<i>${minus(p.score)}</i>`,
  turn: ({ stage, bidder }, me) => ({ mine: stage === "proba" && bidder === me, hint: "Un răspuns" }),
  strip: ({ stage, used, round, settings, phase }) => (stage === "proba" && used.length ? `<ul class="spuse lunga">${[...used].reverse().map((u) => `<li>${esc(u.name)}</li>`).join("")}</ul>` : phase === "playing" ? `<p class="runda4">Runda ${round} din ${settings.rounds}</p>` : ""),
  score: points,
});
