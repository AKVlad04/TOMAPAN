// Starea unei camere și toate tranzițiile ei. Funcții pure față de rețea: primesc camera și ora curentă.
// Faze: lobby → starting → playing → (grace) → collecting → results → ... → finished → lobby
import {
  CATEGORIES, LETTERS, REASONS, SETTINGS, MIN_PLAYERS, MAX_PLAYERS, MAX_ANSWER, MAX_NOTE, canContest, cleanName, countFilled, inDictionary, isChar, revealMs, stopRule,
} from "../public/shared/rules.js";
import { addRound, closeGame, newGame } from "./history.js";
import { pickLetter, scoreCells, scoreRound } from "./scoring.js";
import { toKey } from "./text.js";

const STARTING_MS = 2100; // literele se rotesc pe ecran
export const REVEAL_MS = 1100; // litera extrasă se vede pe tot ecranul; cronometrul pornește după
const COLLECT_MS = 2000; // cât așteptăm răspunsurile finale de la telefoane
const LEAD_MS = 900; // lovitura STOP se termină înainte de prima categorie
const NEXT_MS = 300; // cât iese categoria veche și ajunge mesajul la toți
const VOTE_MS = 15_000;
const HOST_OFFLINE_MS = 30_000; // tot atât așteptăm un deconectat la „Gata”
const SEAT_OFFLINE_MS = 120_000;
const EMPTY_MS = 30 * 60_000;
const IDLE_MS = 2 * 3600_000;

const IN_ROUND = ["starting", "playing", "grace", "collecting"];

export function createRoom(code, now) {
  return {
    code,
    phase: "lobby",
    seq: 0, // crește la fiecare rundă și nu se resetează niciodată: comenzile vechi nu mai corespund
    round: 0,
    settings: Object.fromEntries(Object.entries(SETTINGS).map(([k, s]) => [k, s.default])),
    categories: CATEGORIES.map((c) => c.id),
    usedLetters: [],
    letter: null,
    startedAt: null,
    deadline: null,
    stoppedBy: null,
    host: null,
    nextId: 1,
    players: [],
    accepted: {}, // categorie → id-uri necunoscute dicționarului, acceptate prin vot până la finalul partidei
    proposals: [], // acceptate prin vot, încă netrimise în stocarea permanentă
    game: null, // fișa partidei în curs, vezi history.js
    saves: [], // partide încheiate, încă nepreluate pentru scrierea în D1
    invites: {}, // cont → { by, at, no }: prietenii chemați din lobby
    contests: [], // contestațiile rundei, în ordine: { cat, id, by, result }; prima fără result se votează acum
    ballots: {}, // jucător → vot, doar pentru contestația curentă; nu se publică
    ready: [],
    answers: {}, // participanții rundei curente → răspunsuri; privat până la results
    times: {}, // jucător → { seen, at: { categorie: ms de la începutul rundei } }, ultima modificare a răspunsului
    locked: [],
    final: [],
    results: null,
    reveal: null, // prezentarea rezultatelor: { i: categoria, at: când începe, bonus: are un răspuns de 20 }; null după ultima categorie
    standings: null,
    activeAt: now,
    emptySince: now,
  };
}

export const active = (room) => room.players.filter((p) => !p.left);
const online = (room) => active(room).filter((p) => p.offlineSince == null);
export const byId = (room, id) => active(room).find((p) => p.id === id);

/** `token` e locul din această cameră; `user` e ID-ul permanent al contului, dacă există, ajunge la ceilalți doar ca să-i poată deschide profilul, cu regulile lui. */
export function join(room, token, rawName, now, look, user = null) {
  const name = cleanName(rawName);
  if (!name) return { error: "Introdu un nume." };
  if (typeof token !== "string" || token.length < 16 || token.length > 64) return { error: "Sesiune invalidă." };

  let player = room.players.find((p) => p.token === token);
  if ((!player || player.left) && active(room).length >= MAX_PLAYERS) {
    return { error: `Camera e plină (${MAX_PLAYERS} jucători).` };
  }
  // După o pauză în care nu a fost nimeni conectat, ceilalți primesc din nou tot timpul de revenire.
  if (!online(room).length) for (const p of active(room)) p.offlineSince = now;
  if (!player) {
    player = { id: `p${room.nextId++}`, token, score: 0 };
    room.players.push(player);
  }
  const taken = active(room).filter((p) => p !== player).map((p) => p.name);
  // La o reconectare fără cont (sesiunea nu a putut fi citită), locul rămâne al aceluiași cont.
  player.user = user ?? (player.left ? null : player.user) ?? null;
  player.name = name;
  for (let i = 2; taken.includes(player.name); i++) player.name = `${name} ${i}`;
  player.char = pickCharacter(room, player, look?.char);
  player.left = false;
  player.offlineSince = null;
  if (!byId(room, room.host)) room.host = player.id;
  room.activeAt = now;
  room.emptySince = null;
  return { id: player.id };
}

export function setOffline(room, id, now) {
  const p = byId(room, id);
  if (!p || p.offlineSince != null) return false;
  p.offlineSince = now;
  if (!online(room).length) room.emptySince = now;
  scoreIfComplete(room, now);
  return true;
}

export function leave(room, id, now) {
  const p = byId(room, id);
  if (!p) return;
  p.left = true; // punctajul rămâne, dacă revine în aceeași partidă
  if (!p.score && !inResults(room, id)) room.players = room.players.filter((x) => x !== p);
  delete room.answers[id];
  room.ready = room.ready.filter((x) => x !== id);
  if (room.host === id) room.host = (online(room)[0] || active(room)[0])?.id ?? null;
  if (!online(room).length) room.emptySince ??= now;
  if (!active(room).length) {
    if (room.results) runVotes(room, now);
    conclude(room, now);
    toLobby(room);
  } else {
    scoreIfComplete(room, now);
    runVotes(room, now);
    advanceIfReady(room, now);
  }
}

function toLobby(room) {
  room.players = active(room);
  for (const p of room.players) p.score = 0;
  Object.assign(room, {
    phase: "lobby", game: null, round: 0, letter: null, startedAt: null, deadline: null, stoppedBy: null,
    accepted: {}, contests: [], ballots: {}, ready: [], answers: {}, times: {}, locked: [], final: [], results: null, reveal: null, standings: null,
  });
}

function startRound(room, now) {
  if (online(room).length < MIN_PLAYERS) return { error: `E nevoie de minimum ${MIN_PLAYERS} jucători conectați.` };
  if (!room.round) room.game = newGame(now);
  else if (room.game) addRound(room.game, room);
  Object.assign(room, {
    phase: "starting",
    seq: room.seq + 1,
    round: room.round + 1,
    letter: pickLetter(LETTERS[room.settings.difficulty], room.usedLetters),
    startedAt: null,
    deadline: now + STARTING_MS,
    stoppedBy: null,
    answers: Object.fromEntries(active(room).map((p) => [p.id, {}])),
    times: Object.fromEntries(active(room).map((p) => [p.id, { seen: 0, at: {} }])),
    contests: [], ballots: {}, ready: [], locked: [], final: [], results: null, reveal: null, standings: null,
  });
}

/** Două scrieri cu același sens (spații, majuscule, diacritice) nu schimbă timpul răspunsului. */
const sense = (v) => toKey(v) || (v ?? "").trim();

function saveAnswers(room, id, { answers: raw, at }, now) {
  if (!room.answers[id] || room.locked.includes(id) || !raw || typeof raw !== "object") return;
  const old = room.answers[id], time = room.times[id], elapsed = Math.max(0, now - room.startedAt);
  room.answers[id] = Object.fromEntries(room.categories.map((cat) => {
    const value = String(raw[cat] ?? "").slice(0, MAX_ANSWER);
    // Telefonul știe clipa exactă a tastării; o acceptăm doar între salvarea precedentă și acum.
    if (sense(value) !== sense(old[cat])) {
      const typed = Number.isFinite(at?.[cat]) ? at[cat] : elapsed;
      time.at[cat] = Math.round(Math.min(elapsed, Math.max(time.seen, typed)));
    }
    return [cat, value];
  }));
  time.seen = elapsed;
}

function collect(room, now) {
  room.phase = "collecting";
  room.deadline = now + COLLECT_MS;
  scoreIfComplete(room, now);
}

/** Calculează imediat ce au răspuns toți cei conectați; altfel decide expirarea din tick(). */
function scoreIfComplete(room, now) {
  if (!IN_ROUND.includes(room.phase)) return;
  const ids = Object.keys(room.answers);
  const waiting = online(room).some((p) => ids.includes(p.id) && !room.final.includes(p.id));
  if (!ids.length || (room.phase === "collecting" && !waiting)) finishRound(room, now);
}

function finishRound(room, now) {
  const { cells, totals } = scoreRound(room);
  const order = {}; // cum apar jucătorii la fiecare categorie: în ordinea în care au terminat, cei fără răspuns la urmă
  for (const [cat, row] of Object.entries(cells)) {
    for (const [id, c] of Object.entries(row)) c.ms = c.status === "empty" ? null : room.times[id].at[cat];
    order[cat] = Object.keys(row).sort((a, b) => (row[a].ms ?? Infinity) - (row[b].ms ?? Infinity) || 0);
  }
  room.results = {
    letter: room.letter,
    stoppedBy: byId(room, room.stoppedBy)?.name ?? null,
    players: active(room).filter((p) => p.id in totals).map(({ id, name, char }) => ({ id, name, char, total: 0 })),
    cells,
    order,
  };
  settle(room);
  room.phase = "results"; // și după ultima rundă: podiumul vine după contestații
  room.reveal = present(room, 0, now + LEAD_MS);
  room.deadline = null;
  room.answers = {};
}

/** Bonusul se fixează la început: un vot de mai târziu nu schimbă durata unei prezentări deja văzute. */
const present = (room, i, at) => ({ i, at, bonus: Object.values(room.results.cells[room.categories[i]]).some((c) => c.points === 20) });

const inResults = (room, id) => Boolean(room.results?.players.some((p) => p.id === id));

/** Recalculează runda și clasamentul. La scor se adaugă doar diferența, deci se poate apela oricând. */
function settle(room) {
  const totals = scoreCells(room.results.cells);
  for (const p of room.results.players) {
    const player = room.players.find((x) => x.id === p.id);
    if (player) player.score += totals[p.id] - p.total;
    p.total = totals[p.id];
  }
  const sorted = room.players.filter((p) => !p.left || inResults(room, p.id)).sort((a, b) => b.score - a.score);
  room.standings = sorted.map(({ id, name, char, score }) => ({
    id, name, char, score, rank: 1 + sorted.filter((x) => x.score > score).length,
  }));
}

/** O categorie poate fi contestată după ce a fost prezentată complet. */
function isPresented(room, cat, now) {
  if (!room.reveal) return true;
  const { i, at, bonus } = room.reveal, k = room.categories.indexOf(cat);
  return k < i || (k === i && now >= at + revealMs(room.results.players.length, bonus));
}

const currentContest = (room) => room.contests.find((c) => !c.result);

/** Celulele hotărâte de un vot: același răspuns, fără cele scrise exact ca în dicționar („Alba Iullia”, dar nu și „Alba Iulia”). */
const contested = (room, { cat, id }) => Object.values(room.results.cells[cat]).filter((c) => c.id === id && canContest(c));

/** Participanții rundei care nu au dat răspunsul contestat. */
function voters(room, contest) {
  const row = room.results.cells[contest.cat], cells = contested(room, contest);
  return room.results.players.filter((p) => byId(room, p.id) && !cells.includes(row[p.id])).map((p) => p.id);
}

/** Închide votul curent dacă a expirat sau au votat toți, apoi trece la următorul din coadă. */
function runVotes(room, now) {
  for (let c; (c = currentContest(room)); ) {
    room.deadline ??= now + VOTE_MS;
    if (now < room.deadline && voters(room, c).some((id) => !(id in room.ballots))) return;
    closeVote(room, c);
  }
}

function closeVote(room, contest) {
  const votes = Object.values(room.ballots);
  const yes = votes.filter(Boolean).length;
  const no = votes.length - yes;
  contest.result = { yes, no };
  room.ballots = {};
  room.deadline = null;
  if (yes === no) return; // egalitate sau niciun vot: rămâne verdictul anterior

  const { cat, id } = contest;
  const same = contested(room, contest);
  if (!same.length) return; // contestație deschisă înainte ca răspunsurile din dicționar să fie protejate
  for (const c of same) c.voted = yes > no;
  const others = (room.accepted[cat] ?? []).filter((x) => x !== id);
  if (yes < no) room.accepted[cat] = others;
  else if (same[0].status === "unknown") {
    room.accepted[cat] = [...others, id];
    room.proposals.push({ category: cat, id, name: same[0].value.trim() });
  }
  settle(room);
}

/** Runda următoare sau, după ultima, podiumul. */
function advance(room, now) {
  if (room.reveal) return { error: "Întâi se prezintă toate categoriile." };
  if (currentContest(room)) return { error: "Se așteaptă încheierea contestațiilor." };
  if (!isLastRound(room)) return startRound(room, now);
  finish(room, now);
}

const isLastRound = (room) => room.settings.rounds > 0 && room.round >= room.settings.rounds;

/** Punctajul e definitiv: partida intră o singură dată la salvat. */
function finish(room, now) {
  if (room.game) {
    addRound(room.game, room);
    room.saves.push(closeGame(room.game, room, now));
    room.game = null;
  }
  room.phase = "finished";
}

/** Toate rundele s-au jucat, dar s-a plecat fără „Gata”: partida e încheiată, nu abandonată. */
export function conclude(room, now) {
  if (room.phase === "results" && isLastRound(room) && !currentContest(room)) finish(room, now);
}

/** Întoarce true dacă au fost toți gata și jocul a mers mai departe. */
function advanceIfReady(room, now) {
  if (room.phase !== "results" || !room.ready.length) return false;
  const waiting = active(room).some((p) =>
    !room.ready.includes(p.id) && (p.offlineSince == null || now - p.offlineSince < HOST_OFFLINE_MS));
  return !waiting && !advance(room, now)?.error;
}

/** Personajul (0–9) rămâne al jucătorului și după ce iese, cât timp mai sunt altele libere; la prima intrare contează preferința. */
function pickCharacter(room, player, preferred) {
  const free = (list) => [...Array(MAX_PLAYERS).keys()].filter((c) => !list.some((p) => p !== player && p.char === c));
  const now = free(active(room));
  const wanted = player.char ?? preferred;
  if (now.includes(wanted)) return wanted;
  return free(room.players)[0] ?? now[0];
}

/** Aplică tot ce a expirat până la `now`. Întoarce true dacă s-a schimbat ceva. */
export function tick(room, now) {
  let changed = false;
  if (room.deadline && now >= room.deadline) {
    changed = true;
    if (room.phase === "starting") {
      room.phase = "playing";
      room.startedAt = now + REVEAL_MS;
      room.deadline = room.settings.seconds ? room.startedAt + room.settings.seconds * 1000 : null;
    } else if (room.phase === "collecting") finishRound(room, now);
    else if (room.phase === "results") runVotes(room, now);
    else collect(room, now);
  }
  if (online(room).length) {
    const gone = (p, ms) => p?.offlineSince != null && now - p.offlineSince >= ms;
    if (gone(byId(room, room.host), HOST_OFFLINE_MS)) {
      room.host = online(room)[0].id;
      changed = true;
    }
    for (const p of active(room).filter((x) => gone(x, SEAT_OFFLINE_MS))) {
      leave(room, p.id, now);
      changed = true;
    }
    changed = advanceIfReady(room, now) || changed;
  }
  return changed;
}

export const isExpired = (room, now) =>
  now - room.activeAt >= IDLE_MS || (room.emptySince != null && now - room.emptySince >= EMPTY_MS);

/** Următorul moment la care camera trebuie trezită. */
export function nextWake(room) {
  const times = [room.activeAt + IDLE_MS];
  if (room.deadline) times.push(room.deadline);
  if (room.emptySince != null) times.push(room.emptySince + EMPTY_MS);
  else {
    for (const p of active(room)) {
      if (p.offlineSince == null) continue;
      times.push(p.offlineSince + SEAT_OFFLINE_MS);
      if (p.id === room.host) times.push(p.offlineSince + HOST_OFFLINE_MS);
    }
  }
  return Math.min(...times);
}

/** Comenzile unui jucător. Întoarce { error }, { quiet: true } (doar salvare) sau nimic. */
export function command(room, id, msg, now) {
  const player = byId(room, id);
  if (!player) return { quiet: true };
  const ticked = tick(room, now);
  room.activeAt = now;
  if (msg.t === "leave") return leave(room, id, now);
  if (msg.seq !== room.seq) return; // comandă de la o rundă anterioară: retrimitem doar starea

  if (msg.t === "answers") {
    const before = countFilled(room.answers[id]);
    if (["playing", "grace", "collecting"].includes(room.phase)) saveAnswers(room, id, msg, now);
    if (room.phase === "collecting" && msg.final && room.answers[id] && !room.final.includes(id)) {
      room.final.push(id);
      scoreIfComplete(room, now);
      return;
    }
    return { quiet: !ticked && countFilled(room.answers[id]) === before };
  }

  if (msg.t === "stop") {
    if (!["playing", "grace", "collecting"].includes(room.phase) || !room.answers[id]) return;
    saveAnswers(room, id, msg, now);
    if (room.phase !== "playing") return; // altcineva a fost mai rapid
    const { need } = stopRule(now - room.startedAt, room.settings.seconds, room.categories.length);
    if (countFilled(room.answers[id]) < need) return { error: `Pentru STOP ai nevoie de ${need} răspunsuri.` };
    room.locked.push(id);
    room.final.push(id);
    room.stoppedBy = id;
    if (!room.settings.grace) return collect(room, now);
    room.phase = "grace";
    room.deadline = Math.min(now + room.settings.grace * 1000, room.deadline ?? Infinity);
    return;
  }

  if (msg.t === "look") {
    if (room.phase !== "lobby") return;
    const char = msg.look?.char;
    if (!isChar(char)) return;
    if (active(room).some((p) => p !== player && p.char === char)) return { error: "Personajul e deja luat. Alege altul." };
    player.char = char;
    return;
  }

  if (["ready", "contest", "vote"].includes(msg.t)) {
    if (room.phase !== "results") return;
    const current = currentContest(room);
    if (msg.t === "ready") {
      if (room.reveal) return;
      if (current) return { error: "Se așteaptă încheierea contestațiilor." };
      if (!room.ready.includes(id)) room.ready.push(id);
      advanceIfReady(room, now);
    } else if (msg.t === "contest") {
      const { cat, id: answer } = msg;
      if (!inResults(room, id)) return { error: "Doar participanții rundei pot contesta." };
      if (!room.categories.includes(cat) || typeof answer !== "string") return;
      if (!isPresented(room, cat, now)) return { error: "Poți contesta după ce apar toate răspunsurile." };
      const cells = Object.values(room.results.cells[cat]).filter((c) => c.id === answer);
      if (!cells.length) return;
      if (!cells.some(canContest)) return { error: cells.some(inDictionary) ? "Răspunsul e confirmat de dicționar și nu poate fi contestat." : "Acest răspuns nu poate fi contestat." };
      if (room.contests.some((c) => c.cat === cat && c.id === answer)) return; // deja contestat în această rundă
      room.contests.push({ cat, id: answer, by: id, result: null });
      room.ready = []; // punctajul se poate schimba: fiecare confirmă din nou după vot
      runVotes(room, now);
    } else if (current && room.contests[msg.n] === current && typeof msg.accept === "boolean"
      && !(id in room.ballots) && voters(room, current).includes(id)) {
      room.ballots[id] = msg.accept;
      runVotes(room, now);
    }
    return;
  }

  if (room.host !== id) return { error: "Doar gazda poate face asta." };
  if (msg.t === "settings" && room.phase === "lobby") {
    for (const [key, { options }] of Object.entries(SETTINGS)) {
      if (options.includes(msg.settings?.[key])) room.settings[key] = msg.settings[key];
    }
  } else if (msg.t === "start" && room.phase === "lobby") {
    return startRound(room, now);
  } else if (msg.t === "start" && room.phase === "results") {
    return advance(room, now);
  } else if (msg.t === "next" && room.phase === "results" && room.reveal?.i === msg.i) {
    if (currentContest(room)) return { error: "Se așteaptă încheierea contestațiilor." };
    if (!isPresented(room, room.categories[msg.i], now)) return;
    room.reveal = msg.i + 1 < room.categories.length ? present(room, msg.i + 1, now + NEXT_MS) : null;
  } else if (msg.t === "end" && room.phase === "results") {
    if (room.reveal) return;
    if (currentContest(room)) return { error: "Se așteaptă încheierea contestațiilor." };
    finish(room, now);
  } else if (msg.t === "rematch" && room.phase === "finished") {
    toLobby(room);
  }
}

/** Răspunsul din dicționar pe care `id` vrea să îl raporteze, sau null. Nu schimbă nimic în cameră. */
export function reportOf(room, id, { seq, cat, of, reason, note = "" }, now) {
  const player = byId(room, id);
  if (!player || seq !== room.seq || !inResults(room, of) || !room.categories.includes(cat) || !Object.hasOwn(REASONS, reason)) return null;
  if (typeof note !== "string" || note.length > MAX_NOTE) return null;
  const cell = room.results.cells[cat][of];
  return inDictionary(cell) && isPresented(room, cat, now) ? { cat, letter: room.results.letter, reason, note: (reason === "other" && note.replace(/\s+/g, " ").trim()) || null, cell, player } : null;
}

/** Ce văd toți jucătorii. Nu conține răspunsuri, voturi, autorii contestațiilor, tokenuri sau litera înainte de start. */
export function publicState(room, now) {
  const contest = currentContest(room);
  return {
    t: "state",
    now,
    code: room.code,
    phase: room.phase,
    seq: room.seq,
    round: room.round,
    settings: room.settings,
    categories: room.categories,
    letter: room.phase === "starting" ? null : room.letter,
    startedAt: room.startedAt,
    deadline: room.phase === "starting" ? null : room.deadline,
    stoppedBy: room.stoppedBy,
    host: room.host,
    players: active(room).map((p) => ({
      id: p.id,
      user: p.user,
      name: p.name,
      char: p.char,
      score: p.score,
      online: p.offlineSince == null,
      inRound: p.id in room.answers,
      filled: countFilled(room.answers[p.id]),
      locked: room.locked.includes(p.id),
      ready: room.ready.includes(p.id),
    })),
    contests: room.contests.map(({ by, ...c }) => c),
    vote: contest ? { n: room.contests.indexOf(contest), voters: voters(room, contest), cast: Object.keys(room.ballots).length } : null,
    results: room.results,
    reveal: room.reveal,
    standings: room.standings,
  };
}
