// Telepatie: un singur răspuns, în secret, apoi gândurile ies la iveală pe rând, iar cine s-a gândit la același lucru se adună sub un singur nor.
// Tot jocul stă într-un ecran; ce se vede în timpul prezentării se calculează din ora serverului, deci un refresh ajunge în același loc.
import { MAX_ANSWER, MIN_PLAYERS, groupsOf, isRight, mindPlan, rootOf, MIND } from "../shared/rules.js";
import { BALLOT } from "../shared/knockout.js";
import { on } from "../arcade.js";
import { ICON, TINT } from "../art.js";
import { EXIT } from "../flat.js";
import { face, guy3d, hop } from "../guy3d.js";
import { many } from "../stats.js";
import { $, calm, clamp, esc, fitText, html, replay, shake } from "../ui.js";
import { COLOR, ballotUI } from "./ballot.js";
import { crier, particles, podiumUI } from "./knockout.js";
import { OPTIONS as MARATON } from "./maraton.js";
import { RULE, aside, roundsUI, summaryOf } from "./rounds.js";

export const OPTIONS = { without: MARATON.without, rounds: RULE.rounds };
export const summary = summaryOf(OPTIONS);

const LABEL = 24; // eticheta cu numele, sub personaj, în px
const GLOW = ["#fff", "#c6ff1a", "#5ff2ff", "#ff9ad2"]; // fiecare grup cu lumina lui

export const create = (kit) => roundsUI(kit, (t) => {
  const { colors, choosing, choose } = ballotUI(t, BALLOT);

  function mind(ctx) {
    const { seq, startedAt } = t.state, [cat] = t.state.categories, info = t.infoOf(cat), plays = Boolean(t.self()?.inRound);
    ctx.el.classList.add("ecran", "lupta", "j-telepatie");
    ctx.el.innerHTML = `<div class="plansa joasa tema" style="${on(colors()[cat] ?? COLOR[info.domain] ?? "#fff")}"><header class="bord">${EXIT}<h1 class="tt">${esc(info.label)}</h1><strong class="tt" role="timer"></strong></header><img src="/img/obj/${info.art}.webp" alt="" decoding="async"><b class="start gros" aria-hidden="true"></b></div><div class="fitil"><i></i></div>
      <div class="arena"><canvas class="raze4" aria-hidden="true"></canvas><div class="actori"></div><canvas class="praf4" aria-hidden="true"></canvas><div class="strigat" aria-hidden="true"></div></div>
      <div class="rand3" hidden></div><div class="maini">${plays ? `<form class="scrie" autocomplete="off"><input maxlength="${MAX_ANSWER}" value="${esc(t.draft.answers[cat])}" aria-label="Răspunsul tău" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="send" /><button aria-label="Trimite">${ICON.check}</button></form>` : `<p class="astept4">${aside(t.self())}</p>`}</div>
      <div class="bara" hidden><button class="gata4"></button><button class="alb incheie" hidden><span>Încheie</span></button></div><p class="sr" role="status"></p>`;
    const title = ctx.$("h1"), timer = ctx.$("[role=timer]"), start = ctx.$(".start"), fuse = ctx.$(".fitil"), bar = ctx.$(".fitil i"), arena = ctx.$(".arena"), field = ctx.$(".actori"), row = ctx.$(".rand3"), hands = ctx.$(".maini"), foot = ctx.$(".bara"), ready = ctx.$(".gata4"), input = ctx.$(".scrie input"), rays = ctx.$(".raze4"), said = ctx.$("[role=status]");
    const dust = particles(ctx.$(".praf4")), shout = crier(ctx, ctx.$(".strigat"), arena, said), g = rays.getContext("2d"), dpr = Math.min(2, devicePixelRatio);
    timer.textContent = MIND.ms / 1000; // titlul se măsoară cu cronometrul lângă el
    fitText(title, 34, 18, () => title.clientWidth);

    const people = new Map(); // id → { el, g, nor, tag, at: [x, y], to: [x, y], word, score }
    let W = 0, H = 0, w = 0, units = [], formed = [], shown = null, done = false, perfect = false, picked = null, streak = null, plan = null, wave = 0, lit = false, voiced = 0;

    // ---------- locurile ----------

    /** Un grup stă strâns sub norul lui; `cols` pe rând, ca zece oameni să încapă și pe un telefon îngust. */
    const shape = (ids, size) => {
      const n = ids.length, cols = n > 4 ? Math.ceil(n / 2) : n, lines = Math.ceil(n / cols), wide = size * (n > 1 ? 1 + (cols - 1) * 0.8 : 1.1), cloud = n > 1 ? Math.min(wide, size * 2.1) : size * 1.1, up = cloud * 0.56 - size * 0.12;
      return { ids, cols, wide, cloud, up, high: up + size * (0.76 + (lines - 1) * 0.92) + LABEL };
    };
    const pack = (groups, size) => {
      const rows = [];
      for (const u of groups.map((ids) => shape(ids, size))) {
        if (u.wide > W - 8) return null;
        const last = rows.at(-1);
        if (last && last.wide + u.wide <= W - 8) { last.push(u); last.wide += u.wide; } else rows.push(Object.assign([u], { wide: u.wide }));
      }
      return rows.reduce((s, r) => s + Math.max(...r.map((u) => u.high)), 0) <= H - 34 ? rows : null;
    };
    const sizeFor = (groups) => { for (let s = Math.min(W * 0.6, 230); s > 34; s -= 3) if (pack(groups, s)) return s; return 34; };
    const alone = () => [...people.keys()].filter((id) => !formed.some((f) => f.ids.includes(id))).map((id) => [id]);
    const layout = (still) => {
      if (!H || !people.size) return;
      // Mărimea rămâne aceeași toată prezentarea: cea cu care încap și fiecare singur, și toți pe grupuri.
      const all = [...people.keys()], groups = t.state.results ? groupsOf(t.state.results.cells[cat]) : [], rest = all.filter((id) => !groups.some((x) => x.includes(id))).map((id) => [id]);
      const size = Math.min(sizeFor(all.map((id) => [id])), groups.length ? sizeFor([...groups, ...rest]) : Infinity);
      if (size !== w) { w = size; field.style.setProperty("--w", `${w}px`); }
      const rows = pack([...formed.map((f) => f.ids), ...alone()], w) ?? [];
      const free = (H - 34 - rows.reduce((s, r) => s + Math.max(...r.map((u) => u.high)), 0)) / (rows.length + 1);
      let y = 14 + free;
      units = [];
      for (const r of rows) {
        const high = Math.max(...r.map((u) => u.high)), gap = (W - r.wide) / (r.length + 1);
        let x = gap;
        for (const u of r) {
          const top = y + high - u.high;
          u.ids.forEach((id, i) => {
            const line = Math.floor(i / u.cols), inLine = Math.min(u.cols, u.ids.length - line * u.cols), step = w * 0.8;
            people.get(id).to = [x + u.wide / 2 - (w + (inLine - 1) * step) / 2 + (i % u.cols) * step, top + u.up + line * w * 0.92];
          });
          units.push({ ...u, x: x + u.wide / 2, top });
          x += u.wide + gap;
        }
        y += high + free;
      }
      for (const f of formed) {
        const u = units.find((q) => q.ids === f.ids);
        if (!u) continue;
        f.nor.style.cssText = `--cw:${u.cloud}px;left:${u.x}px;top:${u.top}px`;
        write(f.nor, f.word, u.cloud);
      }
      for (const [id, p] of people) { write(p.nor, p.word, w * 1.1); if (still || calm || !p.at) p.at = [...p.to]; place(id); }
    };
    const place = (id) => { const { el, at: [x, y] } = people.get(id); el.style.transform = `translate(${x}px, ${y}px)`; };
    /** Cuvântul, cât de mare încape în nor. */
    const write = (nor, word, cloud) => {
      const span = nor.firstElementChild;
      if (word == null) return;
      span.textContent = word;
      span.style.fontSize = `${clamp((cloud * 1.24) / Math.max(4, ...word.split(/[\s-]/).map((x) => x.length)), 8.5, Math.min(cloud * (word.length > 14 ? 0.115 : 0.15), 30)).toFixed(1)}px`;
    };

    const seat = () => {
      const list = t.state.results?.players ?? t.state.players.filter((p) => p.inRound);
      for (const [id, p] of people) if (!list.some((x) => x.id === id)) { p.el.remove(); people.delete(id); }
      for (const p of list) if (!people.has(p.id)) {
        const el = html(`<div class="actor" style="--c:${TINT[p.char]}">${guy3d(p.char, "calm", { size: "mid" })}<b class="pl"><span>${t.nameOf(p)}</span><i></i></b><button type="button" class="nor4" data-of="${p.id}" tabindex="-1"><span><u></u><u></u><u></u></span></button></div>`);
        field.append(el);
        people.set(p.id, { el, g: $(".g", el), nor: $(".nor4", el), tag: $(".pl i", el), at: null, to: null, word: null, score: null });
      }
    };
    /** Totalul partidei, așa cum crește pe măsură ce apar potrivirile. */
    const tally = () => {
      const { results, standings } = t.state;
      for (const [id, p] of people) {
        const total = results?.players.find((x) => x.id === id)?.total ?? 0, now = standings?.find((x) => x.id === id)?.score ?? 0;
        const score = !results ? now : done ? now : now - total + (formed.find((f) => f.ids.includes(id))?.ids.length - 1 || 0) * MIND.points;
        if (p.score === score) continue;
        const up = p.score != null && score > p.score;
        if (up) { const b = html(`<b class="plus4">+${score - p.score}</b>`); p.el.append(b); ctx.after(1500, () => b.remove()); }
        p.score = score;
        p.tag.textContent = score;
        if (up) replay(p.tag, "bum");
      }
    };

    // ---------- prezentarea ----------

    const cellOf = (id) => t.state.results.cells[cat][id];
    const reveal = (id, still) => {
      const p = people.get(id), c = cellOf(id);
      if (!p || p.nor.classList.contains("spus")) return;
      p.word = t.written(c);
      p.nor.classList.add("spus");
      p.nor.classList.toggle("strain", !isRight(c));
      p.nor.setAttribute("aria-label", `${p.el.querySelector(".pl span").textContent}: ${p.word}`);
      write(p.nor, p.word, w * 1.1);
      if (still) return;
      replay(p.nor, "apare4");
      hop(p.g);
      face(p.g, isRight(c) ? "shout" : "worry", 700);
    };
    const join = (ids, still) => {
      const cells = ids.map(cellOf), best = cells.find((c) => c.name && !c.same) ?? cells[0], word = best.name ?? t.written(best);
      const nor = html(`<button type="button" class="nor4 mare spus" data-of="${ids[0]}" aria-label="${esc(word)}, ${ids.length} jucători"><span></span></button>`), f = { ids, nor, word, color: GLOW[formed.length % GLOW.length], born: performance.now() };
      field.append(nor);
      formed.push(f);
      for (const id of ids) { const p = people.get(id); p.nor.classList.add("topit"); face(p.g, "win"); }
      layout(still);
      tally();
      if (still) return;
      nor.classList.add("apare4");
      ctx.after(420, () => {
        for (const id of ids) hop(people.get(id).g);
        const u = units.find((q) => q.ids === ids);
        if (u) dust.burst({ x: u.x, y: u.top + u.cloud * 0.3, n: 16 + ids.length * 5, colors: [f.color, "#fff"], speed: [80, 330], size: [3, 7], gravity: 160, life: [0.5, 1.2], kind: "foc" });
      });
      said.textContent = `${word}: ${ids.length} jucători, câte ${(ids.length - 1) * MIND.points} puncte`;
    };
    const party = () => { for (const x of [0.06, 0.94]) dust.burst({ x: W * x, y: H * 0.85, n: 44, colors: ["#c6ff1a", "#5ff2ff", "#fff", "#ff9ad2"], speed: [260, 720], angle: [-Math.PI / 2 - (x - 0.5) * 1.1, 0.5], size: [6, 13], gravity: 560, life: [1.4, 2.6], kind: "bit" }); };
    const step = (now, still) => {
      for (; voiced < plan.say.length && now >= plan.say[voiced].at; voiced++) reveal(plan.say[voiced].id, still);
      while (formed.length < plan.groups.length && now >= plan.groups[formed.length].at) join(plan.groups[formed.length].ids, still);
      if (plan.perfect == null || perfect || now < plan.perfect) return;
      perfect = true;
      ctx.el.classList.add("perfecta");
      if (still) return;
      shout("Telepatie perfectă", "Toți v-ați gândit la același lucru", 3300, "tau");
      shake(arena, true);
      party();
      if (!calm) ctx.after(1100, party);
      for (const p of people.values()) { face(p.g, "waveA"); hop(p.g); }
    };
    /** Prezentarea s-a încheiat: se văd toate, se pot uni nori, se trece mai departe. */
    const finish = (still) => {
      step(Infinity, still);
      done = true;
      ctx.el.classList.add("gata");
      tally();
      for (const [id, p] of people) {
        const c = cellOf(id), matched = formed.some((f) => f.ids.includes(id));
        if (c?.status === "empty") { p.nor.classList.add("gol"); p.word = null; }
        if (!perfect) face(p.g, matched ? "win" : c?.status === "empty" ? "sleep" : "calm");
      }
      if (perfect && still && t.state.contests.some((c) => c.into && c.result)) shout("Telepatie perfectă", "Toți v-ați gândit la același lucru", 2600, "tau"); // au ajuns la același nor prin vot
      if (!formed.length && !still) shout("Nicio potrivire", "Fiecare cu gândul lui", 1900);
      for (const b of ctx.$$(".nor4")) b.tabIndex = 0;
      foot.hidden = false;
      draw();
    };
    /** Trei la rând: fulger portocaliu între cei doi, +5 la fiecare. */
    const showStreaks = () => {
      const { streaks } = t.state, mine = streaks.find((s) => s.ids.includes(t.me)), names = (ids) => ids.map((id) => (id === t.me ? "Tu" : people.get(id)?.el.querySelector(".pl span").textContent ?? "Cineva")).sort((a, b) => (b === "Tu") - (a === "Tu")).join(" și ");
      streak = streaks;
      picked = null;
      ctx.el.classList.add("serie4");
      const one = mine ?? streaks[0], more = streaks.length - 1;
      shout(`Serie de ${one.n}`, `${names(one.ids)}: +${MIND.bonus} fiecare${more ? `, și încă ${many(more, "o pereche", "perechi")}` : ""}`, 2600 + Math.min(streaks.length, 6) * 500, "foc4");
      for (const id of new Set(streaks.flatMap((s) => s.ids))) { const p = people.get(id); if (!p) continue; hop(p.g); face(p.g, "win"); p.el.classList.add("aprins"); const [x, y] = p.at; dust.burst({ x: x + w / 2, y: y + w * 0.4, n: 14, colors: ["#ffd21a", "#ff8a1a", "#fff"], speed: [120, 380], size: [3, 7], gravity: 300, life: [0.5, 1.1], kind: "foc" }); }
      if (!calm) shake(arena);
    };

    // ---------- legăturile ----------

    const fork = (a, b, k) => { const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1; g.beginPath(); g.moveTo(...a); for (let i = 1; i < 7; i++) { const s = Math.sin(i * 12.9 + Math.floor(k * 14) * 7.3 + a[0]) * Math.min(13, d * 0.14); g.lineTo(a[0] + (dx * i) / 7 - (dy / d) * s, a[1] + (dy * i) / 7 + (dx / d) * s); } g.lineTo(...b); };
    const glow = (color, k) => { g.lineCap = g.lineJoin = "round"; for (const [width, alpha, c] of [[w * 0.2, 0.2, color], [w * 0.1, 0.45, color], [w * 0.035, 1, "#fff"]]) { g.lineWidth = Math.max(2, width * k); g.globalAlpha = alpha; g.strokeStyle = c; g.stroke(); } g.globalAlpha = 1; };
    const wire = (dt) => {
      if (!formed.length && !lit) return;
      wave += dt;
      lit = formed.length > 0;
      g.clearRect(0, 0, W, H);
      const head = (id) => { const p = people.get(id); return p && [p.at[0] + w / 2, p.at[1] + w * 0.42]; };
      for (const f of formed) {
        const spots = f.ids.map(head).filter(Boolean), u = units.find((q) => q.ids === f.ids), grow = clamp((performance.now() - f.born) / 350, 0.1, 1), beat = 1 + Math.sin(wave * 5) * 0.16;
        if (!u) continue;
        const hub = [u.x, u.top + u.cloud * 0.3];
        for (const s of spots) {
          const end = [hub[0] + (s[0] - hub[0]) * grow, hub[1] + (s[1] - hub[1]) * grow];
          g.beginPath(); g.moveTo(...hub); g.lineTo(...end); glow(f.color, beat);
        }
        for (let i = 1; i < spots.length; i++) { g.beginPath(); g.moveTo(...spots[i - 1]); g.lineTo(...spots[i]); glow(f.color, beat * grow); }
      }
      for (const { ids } of streak ?? []) { const [a, b] = ids.map(head); if (a && b) { fork(a, b, wave); glow("#ff8a1a", 1.5); } }
    };

    // ---------- câmpul și butoanele ----------

    if (input) {
      const focus = () => { if (!t.state.results) input.focus({ preventScroll: true }); };
      ctx.after(60, focus);
      ctx.on("click", ".tema,.arena", (_, e) => { if (!e.target.closest(".exit")) focus(); });
      ctx.on("pointerdown", ".scrie button", (_, e) => e.preventDefault()); // altfel atingerea butonului ar închide tastatura
      const keep = () => {
        t.draft.answers[cat] = input.value;
        t.draft.at[cat] = Math.max(0, Math.round(t.serverNow() - startedAt));
      };
      ctx.on("input", ".scrie input", () => { if (t.serverNow() < startedAt) return void (input.value = ""); keep(); hands.classList.remove("trimis4"); t.saveSoon(300); });
      ctx.on("submit", "form", (_, e) => {
        e.preventDefault();
        if (!input.value.trim() || t.serverNow() < startedAt) return;
        keep();
        t.sendAnswers();
        hands.classList.add("trimis4");
        replay(hands, "bine");
      });
    }
    ctx.on("click", ".nor4", (b, e) => {
      if (!done || streak) return;
      e.stopPropagation();
      const { of } = b.dataset, c = cellOf(of);
      if (!c || c.status === "empty") return;
      const from = picked && cellOf(picked);
      if (from && rootOf(from) !== rootOf(c) && t.state.results.players.some((p) => p.id === t.me)) { t.send("contest", { cat, id: from.id, into: c.id }); picked = null; } else picked = picked === of ? null : of;
      draw();
    });
    ctx.on("click", ".contest", (b) => { t.send("contest", { cat: b.dataset.cat, id: b.dataset.id }); picked = null; draw(); });
    ctx.on("click", ".flag", (b) => t.report(b.dataset));
    ctx.on("click", ".gata4", () => t.send(t.self()?.ready ? "start" : "ready"));
    ctx.on("click", ".incheie", () => kit.ask("Închei partida pentru toți?", "Închei", () => t.send("end")));

    /** Rândul de sub scenă și butonul „Gata”, după prezentare. */
    const draw = () => {
      if (!done) return;
      const { round, settings } = t.state, players = t.state.players.filter((p) => !p.watching), plays = !t.self()?.watching, last = round >= settings.rounds, mine = t.self()?.ready, count = players.filter((p) => p.ready).length, enough = last || players.filter((p) => p.online).length >= MIN_PLAYERS, force = mine && t.isHost(), c = picked && cellOf(picked);
      const several = units.length > 1 && new Set([...people.keys()].map((id) => cellOf(id)).filter((x) => x && x.status !== "empty").map(rootOf)).size > 1;
      const text = streak ? "" : c ? `<div class="detaliu"><p><b>${esc(t.written(c))}</b><small>${several ? "Atinge norul care înseamnă același lucru" : esc(t.verdict(c, cat))}</small></p>${t.actionOn(cat, picked, c)}</div>` : several ? '<p class="sfat4">Doi nori înseamnă același lucru? Atinge-i pe rând.</p>' : "";
      if (row.drawn !== text) row.innerHTML = row.drawn = text;
      row.hidden = !text;
      for (const b of ctx.$$(".nor4")) { const own = cellOf(b.dataset.of); b.setAttribute("aria-pressed", Boolean(c && own && rootOf(own) === rootOf(c))); }
      ctx.el.classList.toggle("alege4", Boolean(c));
      ready.disabled = Boolean(streak) || !plays || (mine && !(force && enough));
      ready.innerHTML = streak ? "Se adună punctele" : !plays ? "Doar privești" : force ? `<span>${last ? "Vezi podiumul" : "Pornește acum"}</span>` : mine ? `Aștept ceilalți, ${count} din ${players.length}` : `<span>Gata${count ? `<small>${count} din ${players.length}</small>` : ""}</span>`;
      ctx.$(".incheie").hidden = !t.isHost() || last || Boolean(streak);
    };

    const fit = () => {
      const width = arena.clientWidth, height = arena.clientHeight;
      if (!height || (width === W && height === H)) return;
      [W, H] = [width, height];
      dust.resize(W, H);
      rays.width = W * dpr;
      rays.height = H * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      layout(true);
    };
    const update = () => {
      const { phase, results, streaks, players } = t.state;
      if (t.state.seq !== seq) return;
      seat();
      for (const [id, p] of people) p.el.classList.toggle("dus", !players.find((x) => x.id === id)?.online);
      if (!results) {
        for (const p of players) { const s = people.get(p.id); if (!s) continue; const has = p.filled > 0; if (has && !s.nor.classList.contains("are")) hop(s.g); s.nor.classList.toggle("are", has); }
        tally();
        return layout();
      }
      if (!plan) {
        plan = mindPlan(results, cat);
        input?.blur();
        hands.hidden = fuse.hidden = true;
        timer.textContent = "";
        ctx.el.classList.remove("numara", "grabit");
        ctx.el.classList.add("dezvaluie");
        for (const [id, p] of people) if (cellOf(id)?.status === "empty") p.nor.classList.add("gol");
        fit();
        layout();
        const late = t.state.reveal ? t.serverNow() - t.state.reveal.at : Infinity;
        if (late >= plan.ms) finish(true); else step(late - 600, true);
      }
      tally();
      if (streaks?.length && t.state.deadline && !streak && phase === "results") showStreaks();
      draw();
    };
    const sized = new ResizeObserver(fit);
    sized.observe(arena);
    ctx.cleanup(() => sized.disconnect());
    ctx.el.classList.toggle("numara", t.serverNow() < startedAt);
    update();
    fit();

    ctx.raf((dt) => {
      const now = t.serverNow(), { phase } = t.state;
      if (!plan) {
        const past = now - startedAt, soon = past < 0, over = past >= MIND.ms || phase === "collecting", left = over ? 0 : soon ? MIND.ms : MIND.ms - past, whole = String(Math.ceil(left / 1000));
        if (timer.textContent !== whole) timer.textContent = whole;
        const rush = !soon && !over && left <= 3000;
        ctx.el.classList.toggle("grabit", rush);
        if (rush && whole !== shown) { shown = whole; replay(timer, "bum"); }
        ctx.el.classList.toggle("numara", soon);
        bar.style.setProperty("--k", left / MIND.ms);
        if (soon) { const n = String(Math.min(3, Math.ceil(-past / 1000))); if (start.textContent !== n) { start.textContent = n; replay(start, "nou"); } }
        if (input) {
          input.readOnly = over;
          hands.classList.toggle("tau", !soon && !over);
          const hint = over ? "Se adună gândurile" : soon ? "Pregătește-te" : document.activeElement !== input ? "Atinge aici și scrie" : "La ce se gândesc ceilalți?";
          if (input.placeholder !== hint) input.placeholder = hint;
        }
      } else if (!done) {
        const at = t.state.reveal ? now - t.state.reveal.at : Infinity;
        if (at >= plan.ms) finish(); else step(at);
      }
      const k = 1 - Math.exp(-dt * 6.5);
      for (const [id, p] of people) if (p.to && p.at && Math.abs(p.to[0] - p.at[0]) + Math.abs(p.to[1] - p.at[1]) > 0.3) { p.at = p.at.map((v, i) => v + (p.to[i] - v) * k); place(id); }
      wire(dt);
      dust.step(dt);
    });
    return update;
  }

  return {
    get play() { return choosing() ? "choose" : "arena"; },
    after: "arena",
    screens: { choose, arena: mind, podium: podiumUI(kit, t, (n) => `${n} ${t.points(n)}`) },
  };
});
