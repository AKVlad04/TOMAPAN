// Maraton: votul secret al categoriei, un câmp cu oricâte răspunsuri, apoi toate deodată, în trei valuri: greșite, comune, unice.
import { DOMAINS } from "../shared/categories.js";
import { CHOICE, MAX_ANSWER, MAX_WORDS, waveOf, wavesOf } from "../shared/rules.js";
import { on } from "../arcade.js";
import { ICON, TINT } from "../art.js";
import { EXIT } from "../flat.js";
import { face, guy3d, hop } from "../guy3d.js";
import { many, noun } from "../stats.js";
import { calm, clamp, esc, fitText, html, replay, shake } from "../ui.js";
import { RULE, rivals, roundsUI, summaryOf } from "./rounds.js";

const GREEN = "#10b892";
export const OPTIONS = {
  without: { name: "Din ce se votează", text: (v) => DOMAINS[v], say: (v) => (v?.length ? many(Object.keys(DOMAINS).length - v.length, "un domeniu", "domenii") : "toate domeniile") },
  seconds: { ...RULE.seconds, name: "Durata unei runde" },
  rounds: RULE.rounds,
};
export const summary = summaryOf(OPTIONS);

const WAVE = {
  wrong: { title: "Greșite", color: "#ff6a1a", mood: "worry", each: "0 puncte" },
  common: { title: "Comune", color: "#2f6bff", text: "#7ea3ff", mood: "calm", each: "câte 5" },
  unique: { title: "Unice", color: "#c6ff1a", mood: "win", each: "câte 10" },
};
// Culoarea domeniului; dacă două propuneri sunt din același, a doua ia prima culoare liberă.
const COLOR = { original: "#ff6a1a", geografie: "#2f6bff", sport: "#10b892", filme: "#7a4dff", muzica: "#ff5fa8", mancare: "#ffd21a", natura: "#c6ff1a", branduri: "#ff3b30", gaming: "#a47bff", obiecte: "#19c9e8", amuzante: "#ff9a78" };
const LAND = 450; // titlul valului se vede puțin înainte să cadă primul răspuns

export const create = (kit) => roundsUI(kit, (t) => {
  /** Culorile propunerilor, aceleași la vot și în rundă. */
  const colors = () => (t.state.options ?? []).reduce((all, id) => {
    const own = COLOR[t.infoOf(id).domain];
    return { ...all, [id]: own && !Object.values(all).includes(own) ? own : Object.values(COLOR).find((c) => !Object.values(all).includes(c)) };
  }, {});
  /** Cât de mare încape numele pe bandă: cuvântul cel mai lung pe un rând, totul pe cel mult trei. */
  const sizeOf = (label) => Math.min(label.length > 20 ? 6.6 : 8.2, 70 / Math.max(...label.split(" ").map((w) => w.length))).toFixed(1);
  const picture = ({ art }) => `<img src="/img/obj/${art}.webp" alt="" decoding="async">`;
  /** Cât se votează și cât se vede rezultatul; numărătoarea e deja în ecranul rundei. */
  const choosing = () => t.state.phase === "choosing" || (t.state.phase === "playing" && Boolean(t.state.choice) && t.serverNow() < t.state.startedAt - CHOICE.ready);

  /** Votul secret: trei benzi cât ecranul. Rezultatul rămâne pe aceleași benzi, apoi cea câștigătoare se întinde peste ecranul rundei. */
  function choose(ctx) {
    ctx.el.classList.add("ecran");
    ctx.el.innerHTML = `<header class="bord">${EXIT}<h1 class="tt"></h1><strong class="tt" role="timer"></strong></header><div class="fitil"><i></i></div><div class="optiuni"></div><div class="votanti"></div><p class="nota" role="status"></p><div class="bara"><button class="altele"></button></div>`;
    const title = ctx.$("h1"), timer = ctx.$("[role=timer]"), fuse = ctx.$(".fitil i"), field = ctx.$(".optiuni"), voters = ctx.$(".votanti"), said = ctx.$(".nota"), more = ctx.$(".altele");
    let drawn = null, mine = null, shown = null, who = "", closed = false;
    const pick = (i) => { if (t.state.phase === "choosing") { mine = i; t.send("pick", { i, n: t.state.rerolls }); update(); } };
    const update = () => {
      const { options, choice, rerolls, players, chosen, phase, pick: saved } = t.state, open = phase === "choosing", tint = colors();
      if (drawn !== rerolls) {
        drawn = rerolls;
        mine = saved;
        field.innerHTML = options.map((id, i) => { const c = t.infoOf(id); return `<button class="banda optiune${i % 2 ? " st" : ""}" type="button" data-i="${i}" style="${on(tint[id])};--i:${i}"><span class="fata"><span class="txt"><small>${esc(DOMAINS[c.domain] ?? "")}</small><b class="tt" style="--f:${sizeOf(c.label)}cqw">${esc(c.label)}</b></span>${picture(c)}<i class="bifa">${ICON.check}</i></span></button>`; }).join("");
      }
      ctx.$$(".optiune").forEach((b, i) => { b.setAttribute("aria-pressed", mine === i); b.disabled = !open; });
      ctx.el.classList.toggle("ales", open && mine != null);
      const voted = players.filter((p) => p.online && chosen.includes(p.id)).length, online = players.filter((p) => p.online).length, key = players.map((p) => `${p.id}${p.char}${p.online}${chosen.includes(p.id)}`).join();
      if (who !== key) {
        const before = who;
        who = key;
        voters.style.setProperty("--n", players.length);
        voters.innerHTML = players.map((p) => `<span class="${p.online ? "" : "dus"}${chosen.includes(p.id) ? " votat" : ""}${before && chosen.includes(p.id) && !before.includes(`${p.id}${p.char}${p.online}true`) ? " nou" : ""}">${guy3d(p.char, chosen.includes(p.id) ? "happy" : "calm")}</span>`).join("");
      }
      more.innerHTML = "<span>Altele</span>";
      more.disabled = !open || !t.state.more;
      more.setAttribute("aria-pressed", mine === "altele");
      title.textContent = choice ? (choice.tie ? "Alege norocul" : "Ați ales") : rerolls ? "Alte trei" : "Ce jucăm?";
      said.textContent = choice ? (Object.values(choice.counts).some(Boolean) ? t.infoOf(choice.winner).label : "N-a votat nimeni")
        : `${mine === "altele" ? "Vrei altele. " : mine != null ? "Ai votat, te poți răzgândi. " : "Vot secret. "}${voted} din ${online} au ales`;
      if (!choice || closed) return;
      closed = true;
      // Întâi voturile pe fiecare bandă, apoi cele pierzătoare ies din ecran.
      ctx.el.classList.add("inchis");
      ctx.$$(".optiune").forEach((b, i) => {
        const n = choice.counts[i];
        b.querySelector(".fata").append(html(`<b class="voturi tt" aria-label="${n} voturi">${n}</b>`));
        b.classList.toggle("castiga", options[i] === choice.winner);
      });
      const left = t.state.startedAt - CHOICE.ready - t.serverNow();
      ctx.after(Math.max(0, left - CHOICE.show + 1150), () => ctx.el.classList.add("iese"));
      ctx.after(Math.max(0, left) + 20, () => t.route());
    };
    ctx.on("click", ".optiune", (b) => pick(Number(b.dataset.i)));
    ctx.on("click", ".altele", () => pick("altele"));
    update();
    ctx.raf(() => {
      const open = t.state.phase === "choosing", left = open ? Math.min(CHOICE.ms / 1000, t.secondsLeft()) : 0, whole = Math.ceil(left);
      const text = open ? String(whole) : "";
      if (timer.textContent !== text) timer.textContent = text;
      fuse.style.setProperty("--k", left * 1000 / CHOICE.ms);
      const last = open && whole <= 3;
      ctx.el.classList.toggle("grabit", last);
      if (last && whole !== shown) { shown = whole; replay(timer, "bum"); }
    });
    return update;
  }

  function marathon(ctx) {
    const { categories, startedAt, settings } = t.state, cat = t.infoOf(categories[0]), watching = !t.self()?.inRound, total = settings.seconds * 1000;
    ctx.el.classList.add("ecran");
    ctx.el.innerHTML = `<div class="plansa joasa" style="${on(colors()[cat.id] ?? GREEN)}"><header class="bord">${EXIT}<h1 class="tt">${esc(cat.label)}</h1><strong class="tt" role="timer"></strong></header>${picture(cat)}<b class="start gros" aria-hidden="true"></b></div><div class="fitil"><i></i></div><div class="rivali"></div>
      ${watching ? '<p class="nota">Runda e în curs. Intri la următoarea.</p>' : `<form class="scrie" autocomplete="off"><input maxlength="${MAX_ANSWER}" aria-label="${esc(cat.one)}" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="send" /><button aria-label="Trimite">${ICON.next}</button></form><p class="trimis"><b>0</b><span></span></p><ul class="mele curge" aria-label="Răspunsurile tale"></ul>`}`;
    const input = ctx.$("input"), list = ctx.$(".mele"), sent = ctx.$(".trimis b"), timer = ctx.$("[role=timer]"), fuse = ctx.$(".fitil i"), start = ctx.$(".start");
    fitText(ctx.$("h1"), 34, 19, () => ctx.$("h1").clientWidth);
    ctx.el.classList.toggle("numara", t.serverNow() < startedAt);
    let shown = null;
    /** Același răspuns, scris cu alte majuscule sau spații. Aliasurile se rezolvă la final, pe server. */
    const same = (s) => s.toLowerCase().replace(/\s+/g, "");
    const add = (word) => {
      list.prepend(html(`<li>${esc(word)}</li>`));
      sent.textContent = list.childElementCount;
      sent.nextElementSibling.textContent = list.childElementCount === 1 ? "răspuns trimis" : "răspunsuri trimise";
    };
    if (input) {
      t.draft.answers.forEach(add);
      sent.nextElementSibling.textContent ||= "Scrie, trimite, scrie iar";
      const focus = () => input.focus({ preventScroll: true });
      ctx.after(60, focus);
      ctx.on("click", ".plansa,.rivali", (_, e) => { if (!e.target.closest(".exit")) focus(); });
      ctx.on("pointerdown", ".scrie button", (_, e) => e.preventDefault()); // altfel atingerea butonului ar închide tastatura
      ctx.on("submit", "form", (_, e) => {
        e.preventDefault();
        const word = input.value.trim();
        if (!word || t.state.phase !== "playing" || t.serverNow() < startedAt) return;
        if (t.draft.answers.length >= MAX_WORDS) return t.note(`Cel mult ${MAX_WORDS} de răspunsuri pe rundă.`);
        const twice = t.draft.answers.findIndex((x) => same(x) === same(word)), hint = sent.nextElementSibling;
        sent.parentNode.classList.toggle("dublu", twice >= 0);
        if (twice >= 0) {
          hint.textContent = `Ai trimis deja „${t.draft.answers[twice]}”`;
          replay(list.children[t.draft.answers.length - 1 - twice], "bum");
          shake(ctx.$(".scrie"));
          input.select();
          return focus();
        }
        input.value = "";
        t.draft.answers.push(word);
        add(word);
        replay(sent, "bum");
        list.scrollTop = 0;
        t.sendAnswers();
        focus();
      });
    }
    const update = rivals(t, ctx.$(".rivali"));
    update();
    ctx.raf(() => {
      const now = t.serverNow() - startedAt, over = now >= total || t.state.phase === "collecting", left = Math.ceil((over ? 0 : now < 0 ? -now : total - now) / 1000), last = now >= 0 && left <= 5;
      const soon = now < 0 && !over, text = soon ? "" : String(left);
      if (timer.textContent !== text) timer.textContent = text;
      if (soon && start.textContent !== String(Math.min(3, left))) { start.textContent = Math.min(3, left); replay(start, "nou"); }
      ctx.el.classList.toggle("numara", soon);
      fuse.style.setProperty("--k", now < 0 ? 1 : clamp(1 - now / total, 0, 1));
      if (input) {
        input.readOnly = over;
        const hint = over ? "Se adună răspunsurile" : document.activeElement !== input ? "Atinge aici și scrie" : now < 0 ? "Pregătește-te" : "Scrie un răspuns";
        if (input.placeholder !== hint) input.placeholder = hint;
      }
      ctx.el.classList.toggle("grabit", last);
      if (last && left !== shown) { shown = left; replay(timer, "bum"); }
    });
    return update;
  }

  /** Toate răspunsurile rundei, grupate pe valuri. La cele comune, un singur bilet cu toți autorii. */
  function sorted() {
    const cat = t.state.categories[0], groups = { wrong: [], common: [], unique: [] }, shared = new Map(), repeats = [];
    for (const [of, list] of Object.entries(t.state.results.cells[cat])) {
      list.forEach((c, k) => {
        if (c.repeat) return void repeats.push({ c, who: [of] });
        const kind = waveOf(c), known = kind === "common" && shared.get(c.id);
        if (known) { known.who.push(of); known.ms = Math.max(known.ms, c.ms); return; }
        const item = { c, of, k, who: [of], ms: c.ms, kind };
        if (kind === "common") shared.set(c.id, item);
        groups[kind].push(item);
      });
    }
    for (const kind in groups) groups[kind].sort((a, b) => a.ms - b.ms);
    return { cat, groups, repeats };
  }

  /** Prezentarea și, după ea, lista completă. Tot ce se vede se calculează din ora serverului, deci un refresh ajunge în același loc. */
  function waves(ctx) {
    const { players } = t.state.results, live = Boolean(t.state.reveal), tint = colors()[t.state.categories[0]] ?? GREEN, charOf = (id) => players.find((p) => p.id === id).char;
    ctx.el.classList.add("ecran", "valuri");
    ctx.el.innerHTML = `<div class="plansa joasa val" style="${on(tint)}"><header class="bord">${EXIT}<h1 class="gros"></h1><strong class="tt"></strong></header></div><div class="curge bilete"></div><div class="detaliu" hidden></div>
      <div class="scara" style="--n:${players.length}">${players.map((p) => `<div data-p="${p.id}" style="--c:${TINT[p.char]}">${guy3d(p.char, "happy", { size: "mid" })}<i></i><b>0</b><span>${t.nameOf(p)}</span></div>`).join("")}</div><div class="bara"><button class="mai-departe"></button></div><p class="sr" role="status"></p>`;
    const board = ctx.$(".val"), title = ctx.$(".val h1"), number = ctx.$(".val strong"), field = ctx.$(".bilete"), detail = ctx.$(".detaliu"), bar = ctx.$(".bara"), button = ctx.$(".mai-departe"), said = ctx.$("[role=status]");
    const seats = Object.fromEntries(ctx.$$("[data-p]").map((d) => [d.dataset.p, { d, n: d.querySelector(":scope>b"), g: d.querySelector(".g"), score: -1 }]));
    let data = sorted(), plan = wavesOf(t.state.results), done = false, wave = null, landed = 0, picked = null;

    const head = (name, color, side) => { board.style.cssText = on(color); number.textContent = side; if (title.textContent !== name) { title.textContent = name; fitText(title, 37, 21, () => title.clientWidth); } };
    const setScore = (scores) => {
      const top = Math.max(1, ...players.map((p) => p.total), ...t.state.results.players.map((p) => p.total));
      for (const id in seats) {
        const s = seats[id], v = scores[id] ?? 0;
        if (s.score === v) continue;
        if (s.score >= 0) replay(s.n, "bum");
        s.score = v;
        s.n.textContent = v;
        s.d.style.setProperty("--k", v / top);
      }
    };
    const ticket = ({ c, of, k, who, kind }, still) => {
      const word = kind === "common" ? c.name ?? t.written(c) : t.written(c);
      return `<button type="button" class="bilet ${kind}${still ? " still" : ""}" data-of="${of}" data-k="${k}"${still ? "" : ' tabindex="-1"'}>${esc(word)}<span aria-hidden="true">${who.map((id) => `<i style="--c:${TINT[charOf(id)]}"></i>`).join("")}</span></button>`;
    };

    /** Starea de la momentul `now` al prezentării (ms). */
    const play = (now) => {
      const current = plan.waves.findLast((w) => now >= w.at) ?? null, scores = {};
      if (current?.kind !== wave?.kind) {
        wave = current;
        landed = 0;
        field.innerHTML = "";
        const n = wave.n, { title: name, color, each } = WAVE[wave.kind];
        field.style.setProperty("--f", `${n <= 6 ? 25 : n <= 14 ? 20 : n <= 30 ? 17 : 15}px`);
        head(name, color, each);
        said.textContent = `${name}: ${n}`;
        replay(board, "nou");
        if (!calm) shake(field);
      }
      if (wave) {
        const items = data.groups[wave.kind], due = clamp(Math.floor(((now - wave.at - LAND) / (wave.ms - LAND - 900)) * items.length) + 1, 0, now - wave.at < LAND ? 0 : items.length);
        const fresh = items.slice(landed, due);
        if (fresh.length) {
          field.insertAdjacentHTML("beforeend", fresh.map((x) => ticket(x)).join(""));
          field.scrollTop = field.scrollHeight;
          landed = due;
          for (const id of new Set(fresh.flatMap((x) => x.who))) { if (wave.kind !== "wrong") hop(seats[id].g); face(seats[id].g, WAVE[wave.kind].mood, 800); }
        }
      }
      for (const w of plan.waves) {
        if (w.at > now) break;
        for (const x of data.groups[w.kind].slice(0, w === wave ? landed : undefined)) for (const id of x.who) scores[id] = (scores[id] ?? 0) + x.c.points;
      }
      setScore(scores);
    };

    const best = () => Math.max(1, ...t.state.results.players.map((p) => p.total));
    const drawDetail = () => {
      const c = picked && t.state.results.cells[data.cat][picked.of]?.[picked.k];
      detail.hidden = !c;
      if (!c) return;
      const kind = waveOf(c), who = data.groups[kind].find((x) => x.of === picked.of && x.k === picked.k)?.who ?? [picked.of];
      detail.innerHTML = `<p><b>${esc(t.written(c))}</b><small>${esc(`${who.map((id) => (id === t.me ? "Tu" : players.find((p) => p.id === id).name)).join(", ")}. ${t.verdict(c, data.cat)}${c.points ? `, ${c.points} puncte` : ""}`)}</small></p>${t.actionOn(data.cat, picked.of, c, picked.k)}`;
    };
    /** După prezentare: totul la vedere, de atins pentru detalii, contestare sau raportare. */
    const settle = () => {
      const first = !done, scroll = field.scrollTop;
      done = true;
      data = sorted();
      ctx.el.classList.add("complet");
      head(t.infoOf(data.cat).label, tint, "");
      field.style.setProperty("--f", "16px");
      field.innerHTML = ["unique", "common", "wrong"].filter((k) => data.groups[k].length).map((k) => `<h2 class="tt" style="--k:${WAVE[k].text ?? WAVE[k].color}">${WAVE[k].title} <b>${data.groups[k].length}</b></h2><div>${data.groups[k].map((x) => ticket(x, true)).join("")}</div>`).join("")
        + (data.repeats.length ? `<p class="sters">Repetate, numărate o singură dată: ${esc(data.repeats.map(({ c }) => t.written(c)).join(", "))}</p>` : "") || '<p class="sters">Nimeni n-a trimis niciun răspuns.</p>';
      field.scrollTop = first ? 0 : scroll;
      setScore(Object.fromEntries(t.state.results.players.map((p) => [p.id, p.total])));
      for (const p of t.state.results.players) {
        const s = seats[p.id], won = p.total === best();
        s.d.classList.toggle("prim", won);
        if (first) { face(s.g, won ? "win" : "happy"); if (won) hop(s.g); }
      }
      drawDetail();
    };
    const update = () => {
      const lead = !live || t.isHost();
      if (done) settle();
      bar.classList.toggle("ascuns", !done || !lead);
      button.disabled = !done || !lead || Boolean(t.state.vote);
      button.innerHTML = `<span>Vezi clasamentul${ICON.next}</span>`;
    };
    const sent = Object.values(t.state.results.cells[data.cat]).flat().length;
    head(t.infoOf(data.cat).label, tint, "");
    setScore({});
    if (!live) settle();
    else field.innerHTML = `<p class="cate tt">${sent}<small>${noun(sent, "răspuns trimis", "răspunsuri trimise")}</small></p>`;
    update();

    ctx.raf(() => {
      if (done) return false;
      const now = t.serverNow() - t.state.reveal.at;
      if (now >= t.state.reveal.ms) { settle(); update(); return false; }
      if (now >= (plan.waves[0]?.at ?? Infinity)) play(now);
    });
    ctx.on("click", ".bilet", (b) => {
      if (!done) return;
      const same = picked?.of === b.dataset.of && picked.k === Number(b.dataset.k);
      picked = same ? null : { of: b.dataset.of, k: Number(b.dataset.k) };
      for (const x of ctx.$$(".bilet")) x.setAttribute("aria-pressed", !same && x === b);
      drawDetail();
    });
    ctx.on("click", ".contest", (b) => t.send("contest", { cat: b.dataset.cat, id: b.dataset.id }));
    ctx.on("click", ".flag", (b) => t.report(b.dataset));
    ctx.on("click", ".mai-departe", () => (live ? t.send("next", { i: 0 }) : t.showStandings()));
    return update;
  }

  return {
    get play() { return choosing() ? "choose" : "marathon"; },
    screens: { choose, marathon, reveal: waves, results: waves },
    empty: () => [],
    sheet: (answers) => (Array.isArray(answers) ? answers : []),
    /** Ce nu a confirmat încă serverul; el sare peste ce are deja. */
    payload: () => { const from = t.self()?.filled ?? 0; return { from, words: t.draft.answers.slice(from, from + 50) }; },
  };
});
