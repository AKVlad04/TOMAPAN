// Jocurile pe runde, pe telefon: extragerea, runda cu STOP, prezentarea, rezultatele, votul, clasamentul și podiumul.
// Contractul cu app.js: modulul fiecărui joc dă `OPTIONS` și `summary` pentru reguli, iar `create(kit)`: `screens`, `route(open)`, `welcome(msg)`, `update(state, before, me)`, `message(msg)`, `save()` și `reset()`.
import { CATEGORIES, LETTERS, MAX_ANSWER, MAX_NOTE, MIN_PLAYERS, REASONS, REVEAL, canContest, countFilled, entriesOf, inDictionary, isRight, lengthOf, rootOf, stopRule } from "../shared/rules.js";
import { LIBRARY } from "../shared/categories.js";
import { CROWN, ICON, TINT, guy } from "../art.js";
import { EXIT, mood, pager } from "../flat.js";
import { drawReveal, fontsReady, table } from "../reveal.js";
import { guy3d, tap } from "../guy3d.js";
import { $, calm, clamp, count, esc, fitText, html, replay, screen, shake, sync } from "../ui.js";

/** Regulile alese de gazdă și cum se spun; valorile posibile sunt în catalog. */
export const RULE = {
  rounds: { name: "Runde", text: (v) => v || "∞", say: (v) => (v === 1 ? "o rundă" : v ? `${v} runde` : "runde nelimitate") },
  seconds: { name: "Timp pe rundă", text: (v) => (v ? `${v} s` : "∞"), say: (v) => (v ? `${v} s` : "fără limită de timp") },
  grace: { name: "După STOP", text: (v) => `${v} s`, say: (v) => (v ? `${v} s după STOP` : "fără timp după STOP") },
  difficulty: { name: "Litere", text: (v) => (v === "normal" ? "Normale" : "Și dificile"), say: (v) => (v === "normal" ? "litere normale" : "și litere dificile") },
};
export const summaryOf = (options) => (settings) => Object.entries(options).map(([k, { say }]) => say(settings[k])).join(", ");
export const catOf = (id) => CATEGORIES.find((c) => c.id === id) ?? LIBRARY.find((c) => c.id === id) ?? { id, label: id, one: id };
/** Semnul unei categorii: iconița celor originale, altfel obiectul ei 3D. */
export const signOf = ({ id, art }) => ICON[id] ?? `<img class="semn" src="/img/obj/${art}.webp" alt="">`;

/** Ceilalți jucători din rundă și câte răspunsuri au; cine mai dă unul sare. Întoarce funcția care îi aduce la zi. */
export function rivals(t, box) {
  const seats = new Map();
  return () => {
    const list = t.state.players.filter((p) => p.inRound && p.id !== t.me);
    for (const [id, d] of seats) if (!list.some((p) => p.id === id)) { d.remove(); seats.delete(id); }
    box.style.setProperty("--n", list.length);
    for (const p of list) {
      if (!seats.has(p.id)) seats.set(p.id, box.appendChild(html(`<div style="--c:${TINT[p.char]}">${guy3d(p.char)}<b>${p.filled}</b><span>${esc(p.name)}</span></div>`)));
      const d = seats.get(p.id), n = $(":scope>b", d);
      d.classList.toggle("dus", !p.online);
      if (n.textContent === String(p.filled)) continue;
      n.textContent = p.filled;
      replay(n, "bum");
      tap($(".g", d));
    }
  };
}

/**
 * `kit`: ce dă camera. `post` trimite fără anunț la eșec, `send` adaugă runda și anunță.
 * `game(tools)`: ce are jocul lui: { play: ecranul rundei, screens: ecrane în plus sau în loc, why(c, row): de ce are punctele astea,
 * after: ecranul lui pentru tot ce urmează după rundă, în loc de prezentare, rezultate și clasament,
 * from(i): când a început categoria a i-a, în ms, empty(): foaia goală, sheet(answers): foaia primită la reconectare, payload(): ce se trimite din ea }.
 */
/** Ce citește cine nu joacă runda. */
export const aside = (p) => (p?.watching ? "Doar privești jocul acesta." : "Runda e în curs. Intri la următoarea.");

export function roundsUI({ post, send, ask, note, route, exitRoom, changeGame, skip, serverNow, self, isHost, nameOf, user, social }, game = () => ({})) {
  let state = null, me = null;
  let draft; // foaia proprie { seq, answers, at }; at: când s-a schimbat ultima dată fiecare răspuns, în ms de la începutul rundei
  let finalSentFor = -1;
  let saveTimer = null;
  let after = "standings"; // după prezentare: standings sau results
  let seen = {}; // punctele văzute deja pe ecran la fiecare categorie, ca o corecție prin vot să pornească de la ele
  let page = 0; // pagina de rezultate deschisă
  let drawnSeq = -1; // runda a cărei extragere s-a încheiat pe acest telefon
  let stoppedAt = 0;

  const onlineCount = () => state.players.filter((p) => p.online && !p.watching).length;
  const isPlaying = () => state.phase === "playing" || state.phase === "grace";
  const isLastRound = () => state.settings.rounds > 0 && state.round >= state.settings.rounds;
  /** La Maraton categoriile vin cu starea: administratorul le poate schimba și fără o versiune nouă a aplicației. */
  const infoOf = (id) => state.cats?.[id] ?? catOf(id);
  /** Litera categoriei; la Fulger diferă, la Maraton lipsește. */
  const letterOf = (cat) => state.results.letters?.[cat] ?? state.results.letter;
  /** Răspunsul unui jucător la o categorie; `k`: al câtelea, la Maraton. */
  const cellOf = (cat, of, k = 0) => [state.results.cells[cat][of]].flat()[k];
  const roundOf = () => `Runda ${state.round}${state.settings.rounds ? ` din ${state.settings.rounds}` : ""}`;
  const secondsLeft = () => (state.deadline ? Math.max(0, (state.deadline - serverNow()) / 1000) : Infinity);
  /** „5 puncte”, „105 puncte”, dar „20 de puncte”. */
  const points = (n) => (n === 0 || (n % 100 > 0 && n % 100 < 20) ? "puncte" : "de puncte");
  const listNames = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} și ${names.at(-1)}`);

  function sendAnswers(extra) {
    clearTimeout(saveTimer);
    saveTimer = null;
    return post({ t: "answers", seq: draft.seq, ...(own.payload?.() ?? { answers: draft.answers, at: draft.at }), ...extra });
  }

  /** De ce e greșit un răspuns din dicționar? Jocul merge mai departe în spate, iar alegerea ajunge doar la administrator. */
  function report({ cat, of, k }) {
    const box = $("#report"), c = cellOf(cat, of, k);
    $("p", box).textContent = `Ce e greșit la „${written(c)}”?`;
    $("small", box).textContent = `${infoOf(cat).label}, în dicționar: ${c.name}. Punctele din partidă nu se schimbă.`;
    $("form", box).innerHTML = `${Object.entries(REASONS).map(([id, text]) => `<button value="${id}"${id === "other" ? ' type="button"' : ""}>${text}</button>`).join("")}<button value="">Renunță</button>`;
    // „Alt motiv” cere întâi o explicație, care poate rămâne goală.
    $("[type=button]", box).onclick = () => {
      $("form", box).innerHTML = `<textarea rows="3" maxlength="${MAX_NOTE}" enterkeyhint="send" aria-label="Explicație, opțional" placeholder="Spune pe scurt ce e greșit (opțional)"></textarea><button value="">Renunță</button><button value="other">Trimite</button>`;
      const field = $("textarea", box);
      field.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); $("[value=other]", box).click(); } };
      field.focus();
    };
    box.returnValue = "";
    box.onclose = () => { if (box.returnValue) send("report", { cat, of, k: Number(k ?? 0), reason: box.returnValue, note: $("textarea", box)?.value }); };
    box.showModal();
  }
  const REPORTED = {
    saved: "Mulțumim! Raportul a fost trimis.", known: "Ai raportat deja acest răspuns.",
    limit: "Ai trimis multe rapoarte. Încearcă mai târziu.", failed: "Raportul nu a fost salvat. Încearcă din nou.",
  };

  const VERDICT = {
    valid: (c) => (c.name && c.name.toLowerCase() !== c.value.trim().toLowerCase() ? `Corect: ${c.name}` : "Corect"),
    corrected: (c) => `Corectat: ${c.name}`,
    unknown: (c) => (c.provisional ? "Nu e în dicționar, dar trece dacă nu contestă nimeni" : "Nu e în dicționar"),
    invalid: (c, cat) => (letterOf(cat) ? `Nu se potrivește la ${letterOf(cat)}` : "Nu se potrivește"),
    empty: () => "Fără răspuns",
  };
  const verdict = (c, cat) => (c.voted === false ? "Respins prin vot" : c.voted || c.agreed ? "Acceptat prin vot" : VERDICT[c.status](c, cat));
  const WHY = { 20: "singurul corect", 10: "diferit de ceilalți", 5: "la fel cu altcineva" };
  const why = (c) => [own.why ? own.why(c) : WHY[c.points], c.bonus && `a ${c.streak}-a la rând: +${c.bonus}`].filter(Boolean).map((x) => `, ${x}`).join("");
  const written = (c) => c.value.trim();
  /** Forma pe care o judecă dicționarul: cea corectată, dacă a fost corectată. */
  const judged = (c) => (c.status === "corrected" ? c.name : written(c));
  /** Contestația care hotărăște celula: una despre „Alba Iullia” nu privește și „Alba Iulia”. */
  const contestOf = (cat, c) => canContest(c) && state.contests.find((x) => x.cat === cat && x.id === c.id);
  /** Ce se poate face cu un răspuns prezentat: cel din dicționar se raportează, corectura și cel necunoscut se pun la vot. */
  function actionOn(cat, of, c, k = 0) {
    if (inDictionary(c)) return `<button class="flag" data-cat="${cat}" data-of="${of}" data-k="${k}">Raportează răspunsul</button>`;
    const contest = contestOf(cat, c);
    if (contest) return `<i>${contest.result ? `${contest.result.yes} la ${contest.result.no}` : "La rând"}</i>`;
    if (!canContest(c) || !state.results.players.some((p) => p.id === me)) return "";
    return `<button class="contest" data-cat="${cat}" data-id="${esc(c.id)}">${isRight(c) ? "Contestă" : "La vot"}</button>`;
  }
  /** Un rând de atins și ce iese de sub el. */
  const drawer = (label, text, side) => `<button class="pick" aria-expanded="false" aria-label="${esc(label)}"></button><div class="more"><span>${esc(text)}</span>${side}</div>`;
  const confirmed = (c) => `Confirmat de dicționar${c.name.toLowerCase() === written(c).toLowerCase() ? "" : `: ${c.name}`}`;
  /** Atingerea unui rând îi arată detaliile și le ascunde pe ale celorlalte. */
  function toggleRow(li, e) {
    if (e.target.closest(".more button")) return;
    for (const x of li.parentElement.children) {
      const on = x === li && !x.classList.contains("on");
      x.classList.toggle("on", on);
      $(".pick", x)?.setAttribute("aria-expanded", on);
    }
  }

  const screens = {
    draw(ctx) {
      const pool = [...LETTERS[state.settings.difficulty]].sort(() => Math.random() - 0.5), SKIN = ["lime", "black", "orange", "white"];
      ctx.el.innerHTML = `<div class="burst" aria-hidden="true"></div><b class="big" aria-live="assertive"></b><p>${state.categories.length > 1 ? roundOf() : `${roundOf()}<br>${catOf(state.categories[0]).label}`}</p><div class="peek" aria-hidden="true">${state.players.slice(0, 6).map((p, i) => `<span style="--i:${i}">${guy(p.char)}</span>`).join("")}</div>`;
      const big = ctx.$(".big");
      let shown = false;
      // Tăieturi dure, din ce în ce mai rare: fiecare literă vine cu altă culoare și altă poziție. Litera adevărată vine de la server.
      const cuts = calm || state.phase !== "starting" ? [] : [0, 70, 140, 210, 290, 370, 460, 560, 670, 800, 950, 1130, 1350, 1620];
      cuts.forEach((ms, i) => ctx.after(ms, () => {
        if (shown) return;
        big.textContent = pool[i % pool.length];
        ctx.el.dataset.skin = SKIN[i % 4];
        big.style.transform = `translate(${[0, -14, 16, -8, 12][i % 5]}cqw,${[0, 8, -6, 10, -9][i % 5]}cqh) scale(${[1, 1.35, 0.85, 1.2, 0.95][i % 5]}) rotate(${[0, -8, 6, -4, 9][i % 5]}deg)`;
      }));
      ctx.after(cuts.length ? 1980 : 0, () => { if (!shown) { big.textContent = ""; ctx.el.dataset.skin = "black"; } });
      const update = () => {
        if (shown || state.phase !== "playing") return;
        shown = true;
        big.textContent = state.letter;
        big.style.transform = "";
        ctx.el.dataset.skin = "lime";
        ctx.el.classList.add("done");
        shake(ctx.el, true);
        ctx.$$(".guy").forEach((g) => mood(g, "shout"));
        const { seq } = state;
        ctx.after(Math.max(0, state.startedAt - serverNow()), () => { drawnSeq = seq; route(); });
      };
      update();
      return update;
    },

    round(ctx) {
      drawnSeq = state.seq;
      const watching = !self()?.inRound, { letter, categories } = state;
      ctx.el.classList.toggle("watch", watching);
      ctx.el.innerHTML = `<div class="ghost" aria-hidden="true"></div><header class="head"><b class="letter" aria-label="Litera ${letter}">${letter}</b><div>${EXIT}<p></p><strong role="timer"></strong></div></header><div class="fuse"><i></i></div>
        <div class="race" aria-hidden="true"></div>
        ${watching ? "" : `<form class="strips" autocomplete="off">${categories.map(catOf).map((c) => `<label class="strip"><span class="tile">${ICON[c.id]}</span><input name="${c.id}" value="${esc(draft.answers[c.id])}" placeholder="${c.one}" aria-label="${c.one}" maxlength="${MAX_ANSWER}" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="next" /></label>`).join("")}</form>`}
        <div class="pit"><p role="status"></p>${watching ? "" : '<button class="stop" type="button" data-bleed><svg viewBox="0 0 100 100" aria-hidden="true"><path class="edge" d="M30 1h40l29 29v40L70 99H30L1 70V30z"/><path class="fill" d="M32 6h36l26 26v36L68 94H32L6 68V32z"/></svg><span>STOP</span><small></small></button>'}</div><div class="slamBox" aria-hidden="true"><b>STOP</b></div>`;
      const inputs = ctx.$$("input"), stop = ctx.$(".stop"), race = ctx.$(".race"), pit = ctx.$(".pit p"), label = ctx.$(".head p"), timer = ctx.$("[role=timer]"), fuse = ctx.$(".fuse"), racers = new Map();
      const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
      let stopped = state.phase !== "playing", shown = null, moods = "";

      // Mesajele de la server ating doar cursa, starea câmpurilor și textele; valorile scrise nu se rescriu niciodată.
      const mark = (i) => i.parentNode.classList.toggle("ok", Boolean(i.value.trim()));
      inputs.forEach(mark);
      ctx.on("input", "input", (i) => {
        draft.answers[i.name] = i.value;
        draft.at[i.name] = Math.round(serverNow() - state.startedAt);
        mark(i);
        saveTimer ??= setTimeout(sendAnswers, 400);
      });
      ctx.on("submit", "form", (_, e) => e.preventDefault());
      ctx.on("keydown", "input", (i, e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        const at = inputs.indexOf(i);
        (inputs.slice(at + 1).find((x) => !x.value) ?? inputs.find((x) => !x.value) ?? inputs[(at + 1) % inputs.length]).focus();
      });
      ctx.after(calm ? 0 : 350, () => { if (!ctx.el.contains(document.activeElement)) inputs.find((i) => !i.value)?.focus({ preventScroll: true }); });
      ctx.on("click", ".stop", () => {
        if (!canStop()) return shake(stop);
        clearTimeout(saveTimer);
        saveTimer = null;
        send("stop", { answers: draft.answers, at: draft.at });
      });

      const rule = () => stopRule(serverNow() - state.startedAt, state.settings.seconds, categories.length);
      const canStop = () => state.phase === "playing" && !watching && countFilled(draft.answers) >= rule().need;

      const update = () => {
        const player = self(), locked = Boolean(player?.locked);
        const list = [...(watching ? [] : [player]), ...state.players.filter((p) => p.id !== me)].filter((p) => p?.inRound);
        for (const [id, d] of racers) if (!list.some((p) => p.id === id)) { d.remove(); racers.delete(id); }
        for (const p of list) {
          let d = racers.get(p.id);
          if (!d) {
            d = html(`<div style="--t:${TINT[p.char]}" class="${p.id === me ? "mine" : ""}">${guy(p.char)}<i></i><span>${esc(p.name)}</span></div>`);
            race.append(d);
            racers.set(p.id, d);
          }
          d.classList.toggle("off", !p.online);
        }
        race.style.setProperty("--n", list.length);
        const editable = isPlaying() && !locked;
        for (const i of inputs) if (i.disabled === editable) i.disabled = !editable;
        ctx.el.classList.toggle("sent", state.phase === "collecting" || locked);
        if (state.stoppedBy && !stopped) {
          stopped = true;
          shake(ctx.el, true);
          if (state.stoppedBy === me) { document.activeElement?.blur?.(); ctx.el.classList.add("halted"); }
        }
        const by = state.stoppedBy === me ? "Ai oprit runda" : state.stoppedBy ? `${state.players.find((p) => p.id === state.stoppedBy)?.name ?? "Cineva"} a apăsat STOP` : "";
        setText(label, by || roundOf());
        label.classList.toggle("alarm", Boolean(by));
      };
      update();

      ctx.raf(() => {
        const { phase, settings, players } = state, left = secondsLeft(), whole = Math.ceil(left), { need, next } = rule();
        const total = phase === "grace" ? settings.grace : settings.seconds, last = left <= 5 && isPlaying(), ready = canStop(), mine = countFilled(draft.answers);
        setText(timer, phase === "collecting" ? "0" : Number.isFinite(whole) ? String(whole) : "∞");
        fuse.style.setProperty("--k", phase === "collecting" ? 0 : Number.isFinite(left) && total ? clamp(left / total, 0, 1) : 1);
        if (last && whole !== shown) {
          shown = whole;
          const ghost = ctx.$(".ghost");
          ghost.textContent = whole || "";
          replay(ghost, "hit");
          if (!watching && !self()?.locked) shake(ctx.$(".strips"));
        }
        ctx.el.classList.toggle("last", last);
        if (stop) {
          stop.classList.toggle("ready", ready);
          stop.setAttribute("aria-disabled", !ready);
          setText($("small", stop), ready || phase !== "playing" ? "" : `${mine} din ${need}`);
        }
        setText(pit, watching ? (phase === "collecting" ? "Se adună răspunsurile" : aside(self()))
          : phase === "collecting" ? "Se adună răspunsurile"
          : self()?.locked ? "Ai oprit runda. Ceilalți se grăbesc!"
          : phase === "grace" ? "Termină repede!"
          : ready ? "Lovește STOP!"
          : next ? `Peste ${Math.ceil(next.inMs / 1000)} s ajung ${next.need} răspunsuri` : need === 1 ? "Îți trebuie un răspuns" : `Îți trebuie ${need} răspunsuri`);

        const filled = [...racers.keys()].map((id) => (id === me ? mine : players.find((p) => p.id === id)?.filled ?? 0)), max = Math.max(0, ...filled), key = `${last}${filled}`;
        if (key === moods) return;
        moods = key;
        [...racers.values()].forEach((d, i) => {
          const k = filled[i];
          d.style.setProperty("--k", k / categories.length);
          mood($(".guy", d), k === categories.length ? "win" : last ? "worry" : k && k === max ? "happy" : "calm");
        });
      });
      return update;
    },

    /** O categorie odată. Cadrul se calculează din ora serverului, deci mesajele și refreshul nu repornesc nimic. */
    reveal(ctx) {
      const { seq, categories } = state, n = state.results.players.length;
      ctx.el.innerHTML = `<canvas aria-hidden="true"></canvas>${EXIT}<p class="sr" role="status"></p><ul class="picks"></ul><div class="bar"><button class="next"></button></div>`;
      const canvas = ctx.$("canvas"), g = canvas.getContext("2d"), list = ctx.$(".picks"), bar = ctx.$(".bar"), next = ctx.$(".next"), said = ctx.$("[role=status]");
      let scale = 1, inset = 0, H = 758, dpr = 1, dirty = true, done = false, shown = -1, bump = null, awake = 0, now, last;

      const view = (i) => {
        const cat = categories[i], cells = state.results.cells[cat];
        return {
          i, cat, letter: letterOf(cat), count: categories.length, me, round: roundOf(), title: catOf(cat).label.toUpperCase(), bonus: state.reveal.i === i && state.reveal.bonus, streak: state.reveal.i === i ? state.reveal.streak : 0, next: categories[i + 1] && catOf(categories[i + 1]).label.toUpperCase(),
          hint: "Atinge un răspuns ca să vezi detaliile",
          rows: state.results.order[cat].map((id) => {
            const c = cells[id], p = state.results.players.find((x) => x.id === id);
            return { id, char: p.char, name: p.name, answer: written(c), key: c.id, ms: c.ms - (own.from?.(i) ?? 0), pts: c.points, right: isRight(c), status: c.status, voted: c.voted, streak: c.streak, bonus: c.bonus };
          }),
        };
      };
      const size = () => {
        const w = ctx.el.clientWidth;
        scale = w / 390;
        inset = parseFloat(getComputedStyle(ctx.el).paddingTop);
        bar.style.setProperty("--foot", `${70 * scale}px`);
        H = (ctx.el.clientHeight - inset - (bar.offsetHeight - 70 * scale)) / scale;
        dpr = Math.min(2.5, devicePixelRatio);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(ctx.el.clientHeight * dpr);
        const { top: y, row } = table(H, n);
        list.style.top = `${inset + y * scale}px`;
        list.style.setProperty("--row", `${row * scale}px`);
        dirty = true;
      };
      const resized = new ResizeObserver(size);
      resized.observe(ctx.el);
      ctx.cleanup(() => resized.disconnect());
      fontsReady.then(() => { dirty = true; });

      const finished = () => serverNow() >= state.reveal.at + lengthOf(state.reveal, n);
      const pick = (cat) => (r) => {
        const c = state.results.cells[cat][r.id];
        const text = `${verdict(c, cat)}${why(c)}`, label = `${r.name}: ${r.answer || "fără răspuns"}, ${r.pts} ${points(r.pts)}. ${text}`;
        if (c.status === "empty") return `<li><span class="sr">${esc(label)}</span></li>`;
        const shown = inDictionary(c) ? confirmed(c) : c.status === "corrected" && c.voted == null ? `„${r.answer}” corectat în ${c.name}` : text;
        return `<li>${drawer(label, shown, actionOn(cat, r.id, c))}</li>`;
      };
      /** Ce se vede doar după ce categoria e completă: rândurile de atins și butonul gazdei. */
      const settle = () => {
        const { i } = state.reveal, cat = categories[i];
        done = finished();
        ctx.el.classList.toggle("done", done);
        ctx.el.classList.toggle("lead", done && isHost());
        next.disabled = !done || !isHost() || Boolean(state.vote);
        next.textContent = i + 1 < categories.length ? "Categoria următoare" : "Vezi clasamentul";
        if (!done) return list.replaceChildren();
        sync(list, now.rows.map(pick(cat)));
        const key = `${seq}:${cat}`, pts = Object.fromEntries(now.rows.map((r) => [r.id, r.pts]));
        if (seen[key] && now.rows.some((r) => seen[key][r.id] !== r.pts)) bump = { from: seen[key], start: performance.now() + 300 };
        seen[key] = pts;
      };
      const update = () => {
        if (!state.reveal) return;
        const { i } = state.reveal;
        now = view(i);
        last = i ? view(i - 1) : null;
        if (shown !== i) { shown = i; bump = null; said.textContent = `${catOf(categories[i]).label}, categoria ${i + 1} din ${categories.length}`; }
        dirty = true;
        settle();
      };
      size();
      update();

      ctx.raf(() => {
        if (!state.reveal) return;
        let t = (serverNow() - state.reveal.at) / 1000;
        if (!done && finished()) { settle(); awake = performance.now() + 500; } // cât apare și butonul gazdei
        if (done && !dirty && !bump && performance.now() > awake) return;
        dirty = false;
        let k = bump ? (performance.now() - bump.start) / 900 : 0;
        if (k >= 1) { bump = null; dirty = true; }
        now.bump = bump && { from: bump.from, k: Math.max(0, k) };
        // Fără animații: fiecare jucător apare direct la locul lui, în același ritm.
        if (calm && t >= 0) t = t < REVEAL.intro ? REVEAL.intro - 0.001 : done ? t : REVEAL.intro + Math.min(n, Math.floor((t - REVEAL.intro) / REVEAL.single)) * REVEAL.single;
        const k2 = dpr * scale;
        g.setTransform(k2, 0, 0, k2, 0, inset * dpr);
        if (t < 0 && last) drawReveal(g, last, 1e3, H, clamp(t / 0.24 + 1, 0, 1));
        else drawReveal(g, now, t, H);
      });
      ctx.on("click", ".next", () => send("next", { i: state.reveal.i }));
      ctx.on("click", ".contest", (b) => send("contest", { cat: b.dataset.cat, id: b.dataset.id }));
      ctx.on("click", ".flag", (b) => report(b.dataset));
      ctx.on("click", ".picks li", toggleRow);
      return update;
    },

    results(ctx) {
      const cats = state.categories.map(catOf), { results } = state, mine = results.players.some((p) => p.id === me);
      ctx.el.innerHTML = `<div class="view"><div class="track">${["me", ...cats].map((c, i) => `<section class="scroll">${EXIT}<h2>${i ? c.label : mine ? 'Ai luat <b class="n">0</b> <span></span>' : results.letter ? `Runda cu litera ${results.letter}` : "Rezultatele rundei"}</h2><ul class="${i ? "versus" : "own"}"></ul></section>`).join("")}</div></div><nav class="tabs" aria-label="Categorii" style="grid-template-columns:1.25fr repeat(${cats.length},1fr)"><button data-i="0">${mine ? "Tu" : "Tot"}</button>${cats.map((c, i) => `<button data-i="${i + 1}">${ICON[c.id]}</button>`).join("")}</nav><div class="bar"><button class="ready">Vezi clasamentul</button></div>`;
      const tabs = ctx.$$(".tabs button"), lists = ctx.$$("ul");

      const bonusOf = (x) => (x.bonus ? `<i class="foc">+${x.bonus}</i>` : "");
      const ownRow = (c, i) => {
        const x = state.results.cells[c.id][me];
        if (!x) return `<li><button data-i="${i + 1}"><span class="tile">${ICON[c.id]}</span><span class="t"><em>${c.label}</em></span></button></li>`;
        const text = verdict(x, c.id) + (isRight(x) && !x.points ? why(x) : "");
        return `<li class="p${x.points}" style="--i:${i}"><button data-i="${i + 1}"><span class="tile">${ICON[c.id]}</span><span class="t"><em>${esc(written(x)) || "nimic"}</em>${text === "Corect" || x.status === "empty" ? "" : `<small>${esc(text)}</small>`}</span><b>${x.points}${bonusOf(x)}</b></button></li>`;
      };
      const row = (cat) => (p, i) => {
        const x = state.results.cells[cat][p.id], side = actionOn(cat, p.id, x), known = inDictionary(x);
        return `<li class="p${x.points}" style="--i:${i}">${guy(p.char, x.points >= 10 ? "win" : x.points ? "happy" : "worry")}<span class="t"><small>${nameOf(p)}</small><em>${esc(written(x)) || "nimic"}</em><small class="v">${esc(verdict(x, cat) + why(x))}</small></span>${known ? `<i class="ok">${ICON.check}</i>` : side || "<i></i>"}<b>${x.points}${bonusOf(x)}</b>${known ? drawer(`${p.name}: ${written(x)}. Detalii`, confirmed(x), side) : ""}</li>`;
      };
      const update = () => {
        const { cells, players } = state.results;
        const ordered = [...players].sort((a, b) => (b.id === me) - (a.id === me));
        sync(lists[0], cats.map(ownRow));
        cats.forEach((c, i) => {
          sync(lists[i + 1], ordered.map(row(c.id)));
          const doubt = Object.values(cells[c.id]).some((x) => x.status === "unknown" && x.voted == null && !contestOf(c.id, x)?.result);
          tabs[i + 1].classList.toggle("doubt", doubt);
          tabs[i + 1].setAttribute("aria-label", `${c.label}${doubt ? ", de verificat" : ""}`);
        });
        const total = players.find((p) => p.id === me)?.total;
        if (!mine || total === ctx.total) return;
        ctx.$("h2 span").textContent = points(total);
        count(ctx.$(".n"), ctx.total = total);
      };
      update();
      pager(ctx, page, (i) => { page = i; });
      ctx.on("click", ".contest", (b) => send("contest", { cat: b.dataset.cat, id: b.dataset.id }));
      ctx.on("click", ".flag", (b) => report(b.dataset));
      ctx.on("click", ".versus li", toggleRow);
      ctx.on("click", ".ready", () => { after = "standings"; route(); });
      return update;
    },

    vote(ctx) {
      const { n } = state.vote, contest = state.contests[n], { cat } = contest, { label } = infoOf(cat), place = /^\S+\p{Lu}/u.test(label) ? label : label[0].toLowerCase() + label.slice(1);
      // La Telepatie se votează și dacă două răspunsuri (`y`: cel care rămâne) înseamnă același lucru.
      const row = entriesOf(state.results.cells, cat), y = contest.into && row.find(([, c]) => c.id === contest.into)[1], roots = y && [rootOf(row.find(([, c]) => c.id === contest.id)[1]), rootOf(y)];
      const about = row.filter(([, c]) => (y ? c.id != null && roots.includes(rootOf(c)) : c.id === contest.id && canContest(c))).sort(([, a], [, b]) => (b.id === contest.id) - (a.id === contest.id)), authors = state.results.players.filter((p) => about.some(([id]) => id === p.id)), [[, x]] = about, letter = letterOf(cat);
      const eligible = state.vote.voters.includes(me), fixed = !y && x.status === "corrected", what = y ? `${judged(x)} = ${judged(y)}` : judged(x);
      const who = y ? esc(listNames(authors.slice(0, 3).map((p) => (p.id === me ? "tu" : p.name)))) : authors.some((p) => p.id === me) ? "răspunsul tău" : `${fixed ? "" : "zice "}${esc(listNames(authors.slice(0, 2).map((p) => p.name)))}${authors.length > 2 ? ` și încă ${authors.length - 2}` : ""}`;
      const forms = [...new Set(about.map(([, c]) => `„${written(c)}”`))];
      ctx.el.innerHTML = `<header class="vh"><span class="tile">${signOf(infoOf(cat))}</span><h1>${y ? "Înseamnă același lucru?" : fixed ? "Acceptăm corectura?" : `Merge la ${place}${letter ? ` cu ${letter}` : ""}?`}</h1><strong role="timer"></strong></header><div class="fuse"><i></i></div><div class="sign"><b>${esc(what)}</b></div><div class="by">${authors.slice(0, 3).map((p) => guy(p.char, "worry")).join("")}<span>${who}${fixed ? `, scris ${esc(listNames(forms))}` : ""}</span><a href="https://www.google.com/search?q=${encodeURIComponent(y ? `${judged(x)} ${judged(y)}` : `${judged(x)} ${label}`)}" target="_blank" rel="noopener noreferrer">${ICON.search}Google</a></div>
        <div class="urn" aria-hidden="true"></div><p class="tally" role="status"></p><div class="ring2"><button class="no" data-bleed><span>${y ? "Diferite" : "Respinge"}</span></button><button class="yes" data-bleed><span>${y ? "La fel" : "Acceptă"}</span></button></div>`;
      const sign = ctx.$(".sign b"), urn = ctx.$(".urn"), tally = ctx.$(".tally"), buttons = ctx.$$(".ring2 button");
      fitText(sign, 74, 22, () => ctx.el.clientWidth - 34);
      let over = false;
      // Totalurile de dinainte de vot, ca verdictul să arate diferența reală, cu tot cu seria de la Fulger.
      const totals = () => Object.fromEntries(state.results.players.map((p) => [p.id, p.total])), before = totals();

      const finish = ({ yes, no }) => {
        over = true;
        const won = yes > no, lostVote = yes < no;
        const scores = totals(), moved = state.results.players.filter((p) => scores[p.id] !== before[p.id])
          .sort((a, b) => authors.some((x) => x.id === b.id) - authors.some((x) => x.id === a.id));
        const box = html(`<div class="verdict ${won ? "won" : lostVote ? "lost" : "tie"}" role="status"><h1>${won ? (y ? "LA FEL" : "ACCEPTAT") : lostVote ? (y ? "DIFERITE" : "RESPINS") : "EGALITATE"}</h1><p>${esc(what)}</p><div class="jury">${authors.slice(0, 4).map((p) => `<div>${guy(p.char, won ? "win" : lostVote ? "worry" : "calm")}<span>${nameOf(p)}</span></div>`).join("")}</div>
          <div class="score"><div><b>${yes}</b><span>pentru</span></div><i></i><div><b>${no}</b><span>împotrivă</span></div></div>
          <ul>${moved.slice(0, 4).map((p) => { const d = scores[p.id] - before[p.id]; return `<li>${nameOf(p)}<b>${d > 0 ? "+" : "−"}${Math.abs(d)}</b></li>`; }).join("") || "<li>Punctajul rămâne la fel</li>"}${moved.length > 4 ? `<li>și încă ${moved.length - 4}</li>` : ""}</ul></div>`);
        ctx.el.replaceChildren(box);
        fitText($("h1", box), Math.round(clamp(ctx.el.clientWidth * 0.19, 44, 78)), 30, () => ctx.el.clientWidth - 32);
        if (!calm) {
          shake(box, true);
          box.querySelectorAll(".jury .guy").forEach((g, i) => {
            g.style.transformOrigin = "50% 100%";
            const motion = won ? [[0, 1, 1], [0, 1.12, 0.84], [-34, 0.94, 1.1], [0, 1.12, 0.86], [-22, 0.96, 1.07], [0, 1.08, 0.92], [0, 1, 1]] : lostVote ? [[0, 1, 1], [0, 1.16, 0.76], [0, 1.1, 0.84], [0, 1.12, 0.82]] : [[0, 1, 1], [0, 1.04, 0.95], [0, 1, 1]];
            g.animate(motion.map(([y, sx, sy]) => ({ transform: `translateY(${y}%) scale(${sx},${sy})` })), { duration: won ? 1100 : 700, delay: 220 + i * 70, easing: "ease-in-out", fill: "forwards" });
            if (lostVote) $(".eyes", g).animate([1, 0.08, 1, 1, 0.08, 1].map((k) => ({ transform: `scaleY(${k})` })), { duration: 900, delay: 420 + i * 70 });
          });
        }
        // Dacă urmează alt vot, timpul lui curge deja: verdictul stă mai puțin pe ecran.
        ctx.after(state.vote ? 1500 : 2300, () => {
          screen().done = true;
          if (!state.reveal) { after = "results"; page = state.categories.indexOf(cat) + 1; }
          route();
        });
      };
      const update = () => {
        const { result } = state.contests[n] ?? {};
        if (over) return;
        if (result) return finish(result);
        const { voters, cast } = state.vote;
        while (urn.childElementCount < voters.length) urn.append(document.createElement("i"));
        while (urn.childElementCount > voters.length) urn.lastElementChild.remove();
        [...urn.children].forEach((d, i) => d.classList.toggle("in", i < cast));
        buttons.forEach((b) => { b.disabled = !eligible || state.voted; });
        ctx.el.classList.toggle("voted", state.voted);
        const waiting = state.contests.length - n - 1;
        tally.textContent = `${state.voted ? "Ai votat. " : eligible ? "" : authors.some((p) => p.id === me) ? "Votează ceilalți. " : "Votează cine a jucat runda. "}${cast} din ${voters.length} voturi${waiting ? `, încă ${waiting} la rând` : cast || state.voted ? "" : ", votul e anonim"}`;
      };
      ctx.on("click", ".ring2 button", (b) => {
        if (over || !eligible || state.voted) return;
        const accept = b.classList.contains("yes");
        ctx.el.classList.remove("saidYes", "saidNo");
        ctx.el.classList.add(accept ? "saidYes" : "saidNo");
        shake(ctx.$(".sign"));
        send("vote", { n, accept });
      });
      ctx.raf(() => {
        if (over) return false;
        const left = state.vote?.n === n ? secondsLeft() : 0;
        ctx.$("[role=timer]").textContent = Math.min(15, Math.ceil(left));
        ctx.$(".fuse").style.setProperty("--k", clamp(left / 15, 0, 1));
        ctx.el.classList.toggle("last", left <= 5);
      });
      update();
      return update;
    },

    standings(ctx) {
      ctx.el.innerHTML = `<header class="sh"><h1>Clasament</h1>${EXIT}<div><p role="status"></p><button class="chip">Răspunsuri</button></div></header><ol class="run"></ol><div class="bar split"><button class="main"></button><button class="end">Încheie</button></div>`;
      const list = ctx.$("ol"), bar = ctx.$(".bar"), main = ctx.$(".main"), end = ctx.$(".end");
      let drawn = "";
      const build = (still) => {
        const gainOf = (id) => state.results.players.find((p) => p.id === id)?.total ?? 0;
        const rank = state.standings, before = [...rank].sort((a, b) => (b.score - gainOf(b.id)) - (a.score - gainOf(a.id))), max = Math.max(1, rank[0]?.score);
        list.classList.toggle("in", still);
        list.style.setProperty("--n", rank.length);
        list.innerHTML = rank.map((p, i) => {
          const was = before.indexOf(p), old = p.score - gainOf(p.id);
          return `<li data-p="${p.id}" style="--from:${was - i};--w:${p.score / max};--w0:${old / max};--t:${TINT[p.char]}"><div class="lane"><span><em>${p.rank}. ${nameOf(p)}</em></span></div><div class="rider">${guy(p.char, p.rank === 1 && p.score ? "win" : was > i ? "happy" : was < i ? "worry" : "calm")}</div><b data-to="${p.score}">${still ? p.score : old}</b></li>`;
        }).join("");
        ctx.$$(".lane em").forEach((e) => fitText(e, Math.round(clamp(list.firstElementChild.clientHeight * 0.33, 17, 24)), 13, () => e.clientWidth));
        if (!still) ctx.after(450, () => { list.classList.add("in"); ctx.$$("ol b").forEach((b) => count(b, Number(b.dataset.to), 1000)); });
      };
      const update = () => {
        const key = JSON.stringify(state.standings);
        if (key !== drawn) { build(Boolean(drawn)); drawn = key; }
        const players = state.players.filter((p) => !p.watching), plays = !self()?.watching, ready = players.filter((p) => p.ready).length, mine = self()?.ready, enough = isLastRound() || onlineCount() >= MIN_PLAYERS;
        for (const li of list.children) {
          const p = players.find((x) => x.id === li.dataset.p), span = $(".lane span", li), tick = $(".ico", span);
          li.classList.toggle("off", !p?.online);
          if (!p?.ready) tick?.remove();
          else if (!tick) span.append(html(ICON.check));
        }
        ctx.$("p").textContent = !enough ? "Mai trebuie un jucător conectat" : ready ? `Gata ${ready} din ${players.length}` : `după ${roundOf().toLowerCase()}`;
        // Gazda poate merge mai departe și fără să aștepte pe toată lumea.
        const force = mine && isHost();
        main.textContent = !plays ? "Doar privești" : force ? (isLastRound() ? "Vezi podiumul" : "Pornește acum") : mine ? "Aștept ceilalți" : "Gata";
        main.disabled = !plays || (mine && !(force && enough));
        end.hidden = !isHost() || isLastRound();
        bar.classList.toggle("split", !end.hidden);
      };
      ctx.on("click", ".main", () => send(self()?.ready ? "start" : "ready"));
      ctx.on("click", ".end", () => ask("Închei partida pentru toți?", "Închei", () => send("end")));
      ctx.on("click", ".chip", () => { after = "results"; route(); });
      update();
      return update;
    },

    podium(ctx) {
      const accounts = new Map(), rank = state.standings, winners = rank.filter((p) => p.rank === 1), solo = winners.length === 1, order = [1, 0, 2].filter((i) => rank[i]);
      ctx.el.innerHTML = `<div class="rays" aria-hidden="true" data-bleed></div><canvas class="conf" aria-hidden="true"></canvas><header class="ph"><h1>${solo ? nameOf(winners[0]) : "Egalitate"}</h1><p>${solo ? (winners[0].id === me ? "Ai câștigat" : "a câștigat") : `${esc(listNames(winners.map((p) => (p.id === me ? "Tu" : p.name)).sort((a, b) => (b === "Tu") - (a === "Tu"))))},`} cu ${winners[0].score} ${points(winners[0].score)}</p></header><div class="stand">${order.map((i) => rank[i]).map((p) => `<div class="pil k${p.rank - 1}" data-p="${p.id}" style="--t:${TINT[p.char]}">${p.rank === 1 ? CROWN : ""}${guy(p.char, p.rank === 1 ? "win" : "happy")}<div class="block"><b>${p.rank}</b><span>${solo && p.rank === 1 ? "" : nameOf(p)}</span><small>${p.score}</small></div><div class="meet"></div></div>`).join("")}</div>
        <ol class="fans">${rank.slice(3).map((p, i) => `<li data-p="${p.id}" style="--i:${i}">${guy(p.char, "happy")}<span>${p.rank}. ${nameOf(p)}</span><small>${p.score}</small><div class="meet"></div></li>`).join("")}</ol><button class="alt" hidden>Schimbă jocul${ICON.next}</button><div class="bar split"><button class="again"></button><button class="exit2">Ieșire</button></div>`;
      fitText(ctx.$("h1"), Math.round(clamp(Math.min(ctx.el.clientWidth * 0.21, ctx.el.clientHeight * 0.11), 50, 88)), 30, () => ctx.$("h1").clientWidth);
      ctx.after(60, () => ctx.el.classList.add("in"));
      ctx.after(calm ? 0 : 2150, () => { shake(ctx.el, true); ctx.el.classList.add("boom"); });
      ctx.on("click", ".again", () => (state.party ? skip() : send("rematch")));
      ctx.on("click", ".alt", changeGame);
      ctx.on("click", ".exit2", () => ask("Ieși din cameră?", "Ies", exitRoom));

      const canvas = ctx.$("canvas"), g = canvas.getContext("2d"), dpr = Math.min(2, devicePixelRatio), W = ctx.el.clientWidth, H = ctx.el.clientHeight, bits = [];
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      g.scale(dpr, dpr);
      const fire = (x, dir) => {
        for (let i = 0; i < 46; i++) {
          const a = -Math.PI / 2 + dir * (0.15 + Math.random() * 0.55), v = 430 + Math.random() * 520;
          bits.push({ x, y: H * 0.8, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: 6 + Math.random() * 9, h: 10 + Math.random() * 15, r: Math.random() * 6, s: Math.random() * 12 - 6, c: ["#c6ff1a", "#ff6a1a", "#fff", TINT[winners[0].char]][i % 4] });
        }
      };
      if (!calm) {
        [2150, 2600, 4200, 6400].forEach((ms) => ctx.after(ms, () => { fire(-5, 1); fire(W + 5, -1); }));
        let t = 0;
        ctx.raf((dt) => {
          t += dt;
          g.clearRect(0, 0, W, H);
          for (let i = bits.length; i--;) {
            const b = bits[i];
            b.vy += 620 * dt; b.vx *= 1 - 0.9 * dt; b.vy *= 1 - 0.7 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.s * dt;
            if (b.y > H + 30) { bits.splice(i, 1); continue; }
            g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.transform(1, 0, -0.35, Math.cos(b.r * 1.7), 0, 0); g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); g.restore();
          }
          return t < 7 || bits.length > 0;
        });
      }
      const update = () => {
        ctx.$(".again").disabled = !state.party && !isHost();
        ctx.$(".alt").hidden = !isHost() || Boolean(state.party);
        ctx.$(".again").textContent = state.party ? (state.party.run.over ? "Podium Party" : "Clasament Party") : isHost() ? "Revanșă" : "Aștept gazda";
        for (const p of state.players) if (p.user) accounts.set(p.id, p.user); // rămân și după ce jucătorul iese
        ctx.$$("[data-p]").forEach((el) => {
          const id = accounts.get(el.dataset.p), { name } = rank.find((p) => p.id === el.dataset.p), meet = $(".meet", el);
          const str = !user() || !id || id === user().id ? "" : `<button class="tap" aria-label="Profil: ${esc(name)}"></button>${social.relationTo(id) === null ? `<button class="plus" aria-label="Adaugă prieten: ${esc(name)}">${ICON.plus}</button>` : ""}`;
          if (meet.drawn !== str) meet.innerHTML = meet.drawn = str;
        });
      };
      ctx.on("click", ".meet button", async (b) => {
        const p = rank.find((x) => x.id === b.closest("[data-p]").dataset.p), id = accounts.get(p.id);
        if (b.classList.contains("tap")) return social.openPerson({ ...p, id });
        b.disabled = true;
        await social.act(id, "add");
        b.disabled = false;
      });
      update();
      return update;
    },
  };

  const own = game({
    get state() { return state; }, get me() { return me; }, get draft() { return draft; },
    sendAnswers, serverNow, self, isHost, nameOf, send, note, isPlaying, secondsLeft, roundOf, points, written, verdict, actionOn, route, infoOf, contestOf, report,
    showStandings() { after = "standings"; route(); },
    /** Trimite ce s-a scris peste cel mult `ms`. */
    saveSoon(ms) { saveTimer ??= setTimeout(sendAnswers, ms); },
  });

  const sheet = (seq = 0) => ({ seq, answers: own.empty?.() ?? {}, at: {} });
  draft = sheet();

  return {
    screens: { ...screens, ...own.screens },
    route(open) {
      const { phase, seq } = state, now = screen();
      if (own.play && ["choosing", "playing", "collecting"].includes(phase)) return open(own.play, seq);
      if (phase === "starting" || (phase === "playing" && drawnSeq !== seq && state.startedAt > serverNow())) return open("draw", seq);
      if (isPlaying() || phase === "collecting") return open("round", seq, now?.name === "draw");
      if (phase === "finished") return open("podium", seq);
      // Cine a apăsat STOP vede întâi lovitura, apoi rezultatele.
      const slam = stoppedAt + 800 - Date.now();
      if (now?.name === "round" && slam > 0) return void setTimeout(() => state && route(), slam);
      if (now?.name === "vote" && !now.done) return now.update();
      if (state.vote) return open("vote", `${seq}:${state.vote.n}`);
      if (own.after) return open(own.after, seq);
      if (state.reveal) return open("reveal", seq);
      open(after, seq);
    },
    welcome(msg) {
      finalSentFor = -1;
      // Aceeași rundă: ce e pe ecran e mai nou decât ce a apucat să ajungă la server.
      if (draft.seq === msg.seq) sendAnswers();
      else draft = { seq: msg.seq, answers: own.sheet?.(msg.answers) ?? msg.answers, at: {} };
    },
    update(next, before, id) {
      state = next;
      me = id;
      if (draft.seq !== state.seq) draft = sheet(state.seq);
      if (before?.seq !== state.seq) { after = "standings"; page = 0; seen = {}; }
      if (before && (before.phase !== state.phase || (state.vote && !before.vote))) $("#report").close(); // votul are doar 15 secunde
      if (state.phase === "collecting" && self()?.inRound && finalSentFor !== state.seq && sendAnswers({ final: true })) finalSentFor = state.seq;
      if (before?.phase === "playing" && !before.stoppedBy && state.stoppedBy === me) stoppedAt = Date.now();
    },
    message(msg) { if (msg.t === "reported") note(REPORTED[msg.state]); },
    /** Pagina intră în fundal: ce s-a scris pleacă acum. */
    save() { if (saveTimer) sendAnswers(); },
    reset() {
      state = me = null;
      draft = sheet();
      seen = {};
      finalSentFor = drawnSeq = -1;
      after = "standings";
      page = 0;
      clearTimeout(saveTimer);
      saveTimer = null;
      $("#report").close();
    },
  };
}
