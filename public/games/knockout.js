// Jocurile judecate pe loc, pe telefon: arena cu categoria sus și câmpul jos, spectatorii, podiumul 3D. Scena fiecărui joc e în modulul lui.
import { DOMAINS } from "../shared/categories.js";
import { BALLOT, FIELDS } from "../shared/knockout.js";
import { MAX_ANSWER, REACTIONS } from "../shared/rules.js";
import { on } from "../arcade.js";
import { ICON, TINT } from "../art.js";
import { EXIT } from "../flat.js";
import { face, guy3d, hop, pose, react, stock } from "../guy3d.js";
import { many } from "../stats.js";
import { $, calm, clamp, esc, fitText, html, replay, screen, shake } from "../ui.js";
import { COLOR, ballotUI } from "./ballot.js";
import { catOf } from "./rounds.js";

/** Domeniile, aceeași regulă la toate; `all`: câte are jocul. */
export const withoutOf = (all) => ({ name: "Domenii", text: (v) => DOMAINS[v], say: (v) => (v?.length ? many(all.length - v.length, "un domeniu", "domenii") : "toate domeniile") });
export const WITHOUT = withoutOf(FIELDS);
export const heart = (cls = "") => `<img class="${cls}" src="/img/obj/inima.webp" alt="">`;

/**
 * `game`: ce are jocul lui:
 *   color(state)               culoarea scenei
 *   scene(stage)               face scena și întoarce { fit(W, H), update(before), frame(now, dt), guyOf(id), slip(id) }; toate în afară de update sunt opționale
 *   everyone                   de la câți jucători îi arată tribuna pe toți, nu doar pe cei care privesc; tag(p): ce scrie sub fiecare
 *   order(a, b), look(p, state)  opțional: ordinea din tribună și expresia fiecăruia
 *   turn(state, me)            { mine, hint }: poate răspunde acum? ce scrie în câmp?
 *   strip(state, me)           rândul de deasupra câmpului
 *   hands(state, me)           opțional: „scrie”, „reactii” sau „panou”, adică butoanele lui, date de panel(state, me, t)
 *   watches(state, p)          opțional: jucătorii din joc care acum doar privesc, din tribună
 *   fast                       câmpul se golește la trimitere, fără să aștepte verdictul
 *   why(msg, t)                opțional: motivul unui răspuns respins, unde nu e cel obișnuit; once: după o greșeală câmpul rămâne gol
 *   score(n)                   ce înseamnă scorul, pe podium
 */
export function knockoutUI({ send, note, ask, route, exitRoom, changeGame, skip, serverNow, self, isHost, nameOf, user, social, post }, game) {
  let state = null, me = null, drawnFor = null;
  const infoOf = (id) => state.cats?.[id] ?? catOf(id);
  const playerOf = (id) => state.players.find((p) => p.id === id);
  /** Numele cuiva din rundă, și după ce a plecat din cameră. */
  const names = new Map();
  const called = (id) => (id === me ? "Tu" : names.get(id)?.name ?? "Cineva"), charOf = (id) => names.get(id)?.char ?? 0;
  const list = (ids) => { const all = ids.map(called).sort((a, b) => (b === "Tu") - (a === "Tu")); return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} și ${all.at(-1)}`; };
  /** „Ana iese”, dar „Tu ieși”. */
  const does = (id, he, you) => (id === me ? you : `${called(id)} ${he}`);
  const t = {
    get state() { return state; }, get me() { return me; }, send, note, route, serverNow, self, isHost, nameOf, infoOf, playerOf, called, charOf, list, does,
    secondsLeft: () => (state.deadline ? Math.max(0, (state.deadline - serverNow()) / 1000) : Infinity),
    tag: (p) => (p.alive ? game.tag?.(p) ?? "" : ""),
  };
  const vote = ballotUI(t, BALLOT);

  /** Tot jocul stă într-un singur ecran: rundele care nu trec prin vot continuă în aceeași scenă. */
  function arena(ctx) {
    ctx.el.classList.add("ecran", "lupta", `j-${state.mode}`);
    ctx.el.innerHTML = `<div class="plansa joasa tema"><header class="bord">${EXIT}<h1 class="tt"></h1><b class="litera tt" hidden></b><strong class="tt" role="timer"></strong></header><img alt="" decoding="async"><b class="start gros" aria-hidden="true"></b></div><div class="fitil"><i></i></div>
      <div class="arena"><div class="podea3"></div><div class="actori"></div><canvas aria-hidden="true"></canvas><div class="strigat" aria-hidden="true"></div><p class="motiv" hidden></p></div>
      <div class="tribuna"></div><div class="rand3"></div><div class="maini"></div><p class="sr" role="status"></p>`;
    const board = ctx.$(".tema"), title = ctx.$("h1"), letter = ctx.$(".litera"), timer = ctx.$("[role=timer]"), start = ctx.$(".start"), art = ctx.$(".tema>img"), field = ctx.$(".arena"), stand = ctx.$(".tribuna"), strip = ctx.$(".rand3"), fuse = ctx.$(".fitil"), bar = ctx.$(".fitil i"), hands = ctx.$(".maini"), why = ctx.$(".motiv"), cry = ctx.$(".strigat"), said = ctx.$("[role=status]");
    const dust = particles(ctx.$("canvas"));
    let round = null, playing = null, shown = null, input = null, pending = null, size = "", last = state;

    const stage = {
      ...t, get state() { return state; }, get me() { return me; }, ctx, el: field, field: ctx.$(".actori"), dust,
      shout: crier(ctx, cry, field, said),
      /** Răspunsul acceptat, deasupra cuiva din scenă. */
      ticket(at, word, ms = 1700) {
        const b = html(`<b class="bilet3">${esc(word)}</b>`);
        at.append(b);
        ctx.after(ms, () => b.remove());
      },
    };
    const scene = game.scene(stage);

    const drawHands = () => {
      const kind = game.hands?.(state, me) ?? (state.alive.includes(me) ? "scrie" : "reactii"), panel = kind === "panou" ? game.panel(state, me, t) : "";
      if (playing === kind + panel) return;
      playing = kind + panel;
      hands.classList.remove("tau");
      hands.innerHTML = panel || (kind === "scrie"
        ? `<form class="scrie" autocomplete="off"><input maxlength="${MAX_ANSWER}" aria-label="Răspunsul tău" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="send" /><button aria-label="Trimite">${ICON.next}</button></form>`
        : `<div class="galerie" role="group" aria-label="Reacții">${REACTIONS.map((name, r) => `<button type="button" data-r="${r}" aria-label="${name}">${pose(self().char, r)}</button>`).join("")}</div>`);
      input = kind === "scrie" ? $("input", hands) : null;
      if (input) ctx.after(60, focus);
    };
    const focus = () => input?.focus({ preventScroll: true });
    ctx.on("click", ".tema,.arena", (_, e) => { if (!e.target.closest(".exit")) focus(); });
    ctx.on("pointerdown", ".scrie button", (_, e) => e.preventDefault()); // altfel atingerea butonului ar închide tastatura
    ctx.on("submit", "form", (_, e) => {
      e.preventDefault();
      if (!input) return;
      const value = input.value.trim(), now = Date.now();
      if (!value || state.phase !== "playing" || serverNow() < state.startedAt || !game.turn(state, me).mine) return;
      if (!game.fast && pending && now - pending < 1200) return; // același răspuns nu pleacă de două ori cât se așteaptă verdictul
      pending = now;
      send("answer", { value });
      if (game.fast) input.value = "";
      focus();
    });
    let resting = 0;
    ctx.on("click", "[data-r]", (b) => {
      if (Date.now() < resting || !post({ t: "react", r: Number(b.dataset.r) })) return;
      resting = Date.now() + 950; // serverul primește cel mult o reacție la 0,9 s
      hands.firstChild.classList.add("rest");
      ctx.after(950, () => hands.firstChild.classList.remove("rest"));
    });

    /** Verdictul propriului răspuns; ceilalți primesc doar „slip”. */
    ctx.el.told = (msg) => {
      if (msg.t === "slip") return scene.slip?.(msg.id);
      pending = null;
      if (!input) return;
      if (msg.ok) {
        if (input.value.trim() === msg.value) input.value = "";
        why.hidden = true;
        return replay(hands, "bine");
      }
      why.textContent = game.why?.(msg, t) ?? (msg.why === "used" ? (msg.by === me ? `Ai mai dat „${msg.value}”` : `„${msg.value}” e luat de ${called(msg.by)}`)
        : msg.why === "letter" ? `„${msg.value}” nu merge la ${state.letter}` : `„${msg.value}” nu e în dicționar`);
      said.textContent = why.textContent;
      why.hidden = false;
      replay(why, "nou");
      clearTimeout(why.t);
      why.t = ctx.after(2400, () => { why.hidden = true; });
      shake(hands);
      scene.slip?.(me);
      if (game.once) return void (input.value = "");
      if (game.fast && !input.value) input.value = msg.value; // de corectat, dacă n-a început altul
      if (input.value.trim() === msg.value) input.select();
    };
    /** Reacțiile celor din tribună se joacă la locul lor, nu peste scenă. */
    ctx.el.react = ({ id, r }) => { const g = $(`[data-s="${CSS.escape(id)}"] .g`, stand); if (g) react(g, r, 1800); };

    let standKey = "";
    const drawStand = () => {
      const leaving = state.phase === "outcome" ? state.event?.out ?? [] : []; // cât încă se vede pe scenă, nu e și în tribună
      const people = state.players.filter((p) => state.players.length >= game.everyone || game.watches?.(state, p) || (!p.alive && !leaving.includes(p.id))), look = (p) => game.look?.(p, state) ?? "happy";
      if (game.order) people.sort(game.order);
      const key = JSON.stringify(people.map((p) => [p.id, p.char, p.name, p.alive, p.online, game.tag?.(p, state), look(p)]));
      if (key === standKey) return;
      standKey = key;
      const from = new Map(ctx.$$(".tribuna [data-s]").map((d) => [d.dataset.s, d.offsetLeft]));
      const busy = new Map(ctx.$$(".tribuna [data-s]").map((d) => [d.dataset.s, $(".g", d)]).filter(([, g]) => g.busy));
      stand.style.setProperty("--n", people.length);
      stand.innerHTML = people.map((p) => `<div data-s="${p.id}" class="${p.alive ? "" : "iesit"}${p.online ? "" : " dus"}${p.id === me ? " eu" : ""}" style="--c:${TINT[p.char]}">${guy3d(p.char, look(p), { size: "mid" })}<b>${p.alive && game.tag ? game.tag(p, state) : ""}<span>${p.id === me ? "Tu" : esc(p.name)}</span></b></div>`).join("");
      for (const [id, g] of busy) $(`[data-s="${CSS.escape(id)}"] .g`, stand)?.replaceWith(g);
      if (game.order && !calm) for (const d of stand.children) { const x = (from.get(d.dataset.s) ?? d.offsetLeft) - d.offsetLeft; if (x) d.animate([{ transform: `translateX(${x}px)` }, {}], { duration: 380, easing: "cubic-bezier(.2,.9,.3,1)" }); }
    };

    const fit = () => {
      const W = field.clientWidth, H = field.clientHeight, key = `${W} ${H}`;
      if (!H || key === size) return;
      size = key;
      dust.resize(W, H);
      scene.fit?.(W, H);
    };
    const drawRound = () => {
      const cat = infoOf(state.categories[0]);
      round = state.seq;
      shown = null;
      board.style.cssText = on(vote.colors()[cat.id] ?? COLOR[cat.domain] ?? "#fff");
      title.textContent = cat.label;
      timer.textContent = state.limit && state.phase === "playing" ? state.limit / 1000 : ""; // titlul se măsoară cu cronometrul lângă el
      fitText(title, 34, 18, () => title.clientWidth);
      art.src = `/img/obj/${cat.art}.webp`;
      why.hidden = true;
      if (input) { input.value = ""; focus(); }
      said.textContent = `${cat.label}${state.letter ? `, cu litera ${state.letter}` : ""}`;
    };
    const update = () => {
      const before = last;
      last = state;
      // Votul de după are ecranul lui; până se schimbă, scena rămâne cum era.
      if (state.phase === "choosing") return;
      field.style.cssText = on(game.color(state));
      ctx.el.classList.toggle("finala", Boolean(state.final));
      fuse.hidden = !state.limit;
      drawHands();
      letter.hidden = !state.letter;
      letter.textContent = state.letter ?? "";
      if (round !== state.seq) drawRound();
      drawStand();
      const row = game.strip?.(state, me, t) ?? "";
      if (strip.drawn !== row) strip.innerHTML = strip.drawn = row;
      strip.hidden = !row;
      fit();
      scene.update(before);
    };
    const sized = new ResizeObserver(fit);
    sized.observe(field);
    ctx.cleanup(() => sized.disconnect());
    ctx.el.classList.toggle("numara", serverNow() < state.startedAt);
    update();

    ctx.raf((dt) => {
      const now = serverNow(), live = state.phase === "playing", soon = live && now < state.startedAt, total = state.limit ?? 0;
      const left = !total || !live ? null : soon ? total : Math.max(0, total - (now - state.startedAt)), whole = left == null ? "" : String(Math.ceil(left / 1000));
      if (timer.textContent !== whole) {
        const wider = whole.length > timer.textContent.length;
        timer.textContent = whole;
        if (wider) fitText(title, 34, 18, () => title.clientWidth);
      }
      const last = left != null && !soon && left <= Math.min(4000, total * 0.5);
      ctx.el.classList.toggle("grabit", last);
      if (last && whole !== shown) { shown = whole; replay(timer, "bum"); }
      ctx.el.classList.toggle("numara", soon);
      bar.style.setProperty("--k", left == null ? 1 : left / total);
      if (soon) { const n = String(Math.min(3, Math.ceil((state.startedAt - now) / 1000))); if (start.textContent !== n) { start.textContent = n; replay(start, "nou"); } }
      if (input) {
        const { mine, hint } = game.turn(state, me, t), text = !live ? "" : soon ? "Pregătește-te" : mine && document.activeElement !== input ? "Atinge aici și scrie" : hint;
        hands.classList.toggle("tau", live && !soon && mine);
        if (input.placeholder !== text) input.placeholder = text;
      }
      scene.frame?.(now, dt);
      dust.step(dt);
    });
    return update;
  }

  return {
    screens: { choose: vote.choose, arena, podium: podiumUI({ send, isHost, changeGame, skip, user, social }, t, game.score) },
    route(open) {
      if (state.phase === "finished") return open("podium", state.seq);
      if (vote.choosing()) return open("choose", state.seq);
      open("arena", state.match);
    },
    welcome() {},
    update(next, before, id) {
      state = next;
      me = id;
      if (drawnFor !== state.match) { drawnFor = state.match; names.clear(); }
      for (const p of state.players) { names.set(p.id, p); stock(p.char); }
    },
    message(msg) { if (["judged", "slip"].includes(msg.t)) screen()?.el.told?.(msg); },
    save() {},
    reset() { state = me = drawnFor = null; names.clear(); },
  };
}

/** Podiumul 3D, pentru toate jocurile cu arenă. `score(n)`: ce înseamnă scorul. */
export function podiumUI({ send, isHost, changeGame, skip, user, social }, t, score) {
  return (ctx) => {
    const { state, me } = t, rank = state.standings, [first] = rank, winners = rank.filter((p) => p.rank === 1), tie = winners.length > 1, three = rank.slice(0, 3), kind = rank.length < 3 ? "podium-doi" : three[2].rank === 2 ? "podium-egal" : "podium", accounts = new Map();
    const who = winners.map((p) => (p.id === me ? "Tu" : p.name)).sort((a, b) => (b === "Tu") - (a === "Tu"));
    ctx.el.classList.add("ecran", "final3");
    ctx.el.innerHTML = `<div class="plansa scena3" style="${on("#7a4dff")}"><header class="bord">${EXIT}<div class="titlu3"><h1 class="gros">${tie ? "Egalitate" : first.id === me ? "Ai câștigat" : esc(first.name)}</h1>${tie ? `<p class="tt">${esc(`${who.slice(0, -1).join(", ")} și ${who.at(-1)}`)}</p>` : first.id === me ? "" : '<p class="tt">câștigă partida</p>'}</div></header><canvas aria-hidden="true"></canvas>
      <div class="podium3 ${kind}"><img src="/img/obj/${kind}.webp" alt="">${three.map((p, i) => `<div class="om3 k${i}" style="--i:${i}">${guy3d(p.char, i ? "happy" : "waveA", { size: i ? "mid" : "big", crown: p.rank === 1 })}</div>`).join("")}</div></div>
      <div class="curge"><ol class="ordine">${rank.map((p) => `<li data-p="${p.id}" style="--c:${TINT[p.char]}" class="${p.id === me ? "eu" : ""}"><b class="tt">${p.rank}</b>${guy3d(p.char, p.rank === 1 ? "win" : "happy")}<span><em>${p.id === me ? "Tu" : esc(p.name)}</em><small>${score(p.score)}</small></span><div class="fa"></div></li>`).join("")}</ol><div class="rest3"></div></div>
      <div class="bara"><button class="again"></button><button class="alb altul" hidden><span>Alt joc</span></button></div>`;
    const title = ctx.$("h1"), dust = particles(ctx.$("canvas")), box = ctx.$(".scena3"), pod = ctx.$(".podium3"), rest = ctx.$(".rest3"), [won, ...others] = ctx.$$(".podium3 .g");
    fitText(title, Math.min(58, box.clientHeight * 0.16), 26, () => box.clientWidth - 90);
    const fit = () => {
      dust.resize(box.clientWidth, box.clientHeight);
      const room = box.clientHeight - ctx.$(".titlu3").offsetHeight - ctx.$(".bord").offsetTop - 34;
      pod.style.setProperty("--pw", `${Math.min(box.clientWidth * 0.92, room / 0.76, 440)}px`);
    };
    const sized = new ResizeObserver(fit);
    sized.observe(box);
    ctx.cleanup(() => sized.disconnect());
    fit();
    // Întâi locurile trei și doi, apoi câștigătorul, cu confetti.
    const party = () => { for (const x of [0.06, 0.94]) dust.burst({ x: box.clientWidth * x, y: box.clientHeight * 0.75, n: 44, colors: ["#c6ff1a", "#ff6a1a", "#fff", TINT[first.char]], speed: [260, 760], angle: [-Math.PI / 2 - (x - 0.5) * 1.1, 0.5], size: [6, 13], gravity: 620, life: [1.6, 2.8], kind: "bit" }); };
    ctx.after(calm ? 0 : 900, () => { party(); for (const g of others) face(g, "clapA"); });
    if (!calm) {
      [2100, 3900, 6200].forEach((ms) => ctx.after(ms, () => { party(); hop(won); }));
      let n = 0;
      const id = setInterval(() => { if (won.busy) return; face(won, n % 2 ? "waveA" : "waveB"); others.forEach((g) => face(g, n % 2 ? "clapA" : "clapB")); n++; }, 230);
      ctx.cleanup(() => clearInterval(id));
      ctx.after(9000, () => { clearInterval(id); face(won, "win"); others.forEach((g) => face(g, "happy")); });
    }
    ctx.raf((dt) => { dust.step(dt); });
    ctx.on("click", ".again", () => (t.state.party ? skip() : send("rematch")));
    ctx.on("click", ".altul", changeGame);
    ctx.on("click", "[data-i]", (b) => { b.disabled = true; send("propose", { i: Number(b.dataset.i) }); });
    ctx.on("click", "[data-om]", async (b) => {
      const p = rank.find((x) => x.id === b.closest("[data-p]").dataset.p), id = accounts.get(p.id);
      if (b.dataset.om === "open") return social.openPerson({ ...p, id });
      b.disabled = true;
      await social.act(id, "add");
      b.disabled = false;
    });
    const update = () => {
      const { state } = t;
      ctx.$(".again").disabled = !state.party && !isHost();
      ctx.$(".again").innerHTML = state.party ? `<span>${state.party.run.over ? "Podiumul Party" : "Clasament Party"}</span>` : isHost() ? "<span>Revanșă</span>" : "Revanșa o pornește gazda";
      ctx.$(".altul").hidden = !isHost() || Boolean(state.party);
      for (const p of state.players) if (p.user) accounts.set(p.id, p.user); // rămân și după ce jucătorul iese
      ctx.$$("[data-p]").forEach((li) => {
        const id = accounts.get(li.dataset.p), box = $(".fa", li), str = !user() || !id || id === user().id ? "" : `${social.relationTo(id) === null ? '<button class="cip l" data-om="add">Adaugă</button>' : ""}<button class="cip" data-om="open">Profil</button>`;
        if (box.drawn !== str) box.innerHTML = box.drawn = str;
      });
      const misses = state.misses ?? [], str = misses.length ? `<h2 class="tt">Lipsesc din dicționar?</h2><p>Propune-le și le verificăm pentru partidele viitoare.</p><ul>${misses.map((m, i) => `<li><span><b>${esc(m.value)}</b><small>${esc(t.infoOf(m.cat).label)}</small></span><button type="button" class="cip" data-i="${i}"${m.sent ? " disabled" : ""}>${m.sent ? "Propus" : "Propune"}</button></li>`).join("")}</ul>` : "";
      if (rest.drawn !== str) rest.innerHTML = rest.drawn = str;
    };
    update();
    return update;
  };
}
/** Titlul mare peste scenă; `sub`: a doua linie. */
export function crier(ctx, cry, field, said) {
  let hush = 0;
  return (text, sub = "", ms = 2200, cls = "") => {
    clearTimeout(hush);
    cry.innerHTML = `<div class="${cls}"><b class="gros">${esc(text)}</b>${sub ? `<span class="tt">${esc(sub)}</span>` : ""}</div>`;
    fitText($("b", cry), Math.min(76, field.clientHeight * 0.27), 22, () => field.clientWidth - 48);
    said.textContent = `${text}. ${sub}`;
    hush = ctx.after(ms, () => { cry.innerHTML = ""; });
  };
}

// ---------- scântei, cioburi, confetti ----------

const between = ([a, b]) => a + Math.random() * (b - a);
/** Un singur strat de particule pe scenă. burst: { x, y, n, colors, speed, angle: [direcția, cât se abate], size, gravity, life, kind: „bit”, „foc” sau „fum” }. */
export function particles(canvas) {
  const g = canvas.getContext("2d"), dpr = Math.min(2, devicePixelRatio), bits = [];
  let W = 0, H = 0, dirty = false;
  return {
    resize(w, h) { W = w; H = h; canvas.width = w * dpr; canvas.height = h * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); },
    burst({ x, y, n, colors, speed, angle: [dir, spread] = [0, Math.PI], size, gravity = 0, life, kind }) {
      if (calm) return;
      for (let i = 0; i < n && bits.length < 260; i++) {
        const a = dir + (Math.random() * 2 - 1) * spread, v = between(speed), s = between(size), t = between(life);
        bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s, r: Math.random() * 6, w: Math.random() * 12 - 6, g: gravity, t, all: t, c: colors[i % colors.length], kind });
      }
    },
    step(dt) {
      if (!bits.length && !dirty) return;
      g.clearRect(0, 0, W, H);
      dirty = bits.length > 0;
      for (let i = bits.length; i--;) {
        const b = bits[i];
        b.t -= dt;
        if (b.t <= 0 || b.y > H + 30) { bits.splice(i, 1); continue; }
        b.vy += b.g * dt; b.vx *= 1 - 0.9 * dt; b.vy *= 1 - 0.7 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.w * dt;
        const k = b.t / b.all;
        g.fillStyle = b.c;
        g.globalAlpha = Math.min(1, k * 3);
        if (b.kind === "bit") { g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.transform(1, 0, -0.35, Math.cos(b.r * 1.7), 0, 0); g.fillRect(-b.s / 2, -b.s * 0.8, b.s, b.s * 1.6); g.restore(); }
        else { g.beginPath(); g.arc(b.x, b.y, clamp(b.kind === "fum" ? b.s * 1.5 * Math.sin(Math.PI * Math.sqrt(1 - k * 0.96)) : b.s * k, 0.3, 60), 0, 7); g.fill(); }
      }
      g.globalAlpha = 1;
    },
  };
}
