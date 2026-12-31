// Partea comună a jocurilor pe runde: strângerea răspunsurilor, prezentarea, contestațiile, voturile, „Gata”, clasamentul și podiumul.
// Faze: (starting) → playing → (grace) → collecting → results → ... → finished. Contractul cu camera e descris în index.js.
import { CATEGORIES, MAX_ANSWER, MAX_NOTE, MIN_PLAYERS, REASONS, canContest, countFilled, entriesOf, inDictionary, isRight, lengthOf, rootOf } from "../../public/shared/rules.js";
import { addRound, closeGame, newGame } from "../history.js";
import { judge, scoreCells } from "../scoring.js";
import { active, byId, online } from "../seats.js";
import { toKey } from "../text.js";
import { WORDS } from "../words.js";

const COLLECT_MS = 2000; // cât așteptăm răspunsurile finale de la telefoane
const LATE_MS = 1000; // Fulger: cât mai poate întârzia pe drum un răspuns scris la timp
const LEAD_MS = 900; // lovitura STOP se termină înainte de prima categorie
const NEXT_MS = 300; // cât iese categoria veche și ajunge mesajul la toți
const VOTE_MS = 15_000;
const READY_OFFLINE_MS = 30_000; // cât așteptăm un deconectat la „Gata”
const SUGGESTIONS = 15; // câte răspunsuri necontestate ale unui jucător devin propuneri, pe rundă

const IN_ROUND = ["starting", "playing", "grace", "collecting"];

const RULES = {};
const rulesOf = (room) => RULES[room.mode];

/**
 * Motorul unui joc pe runde. Ce aduce fiecare:
 *   deal(room, now)                      împarte runda: faza, termenul, literele, categoriile
 *   play(room, id, msg, now, ticked)     comenzile din timpul rundei
 *   expire(room, now)                    a trecut termenul, înainte de „collecting”
 *   fields()      câmpurile lui în plus, la valorile din lobby
 *   empty()       foaia goală a unui jucător; implicit { categorie: răspuns }, la Maraton o listă
 *   times()       ce ține minte despre timpul răspunsurilor
 *   score(results, totals)               puncte în plus peste cele din scoring.js
 *   reveal(room, i)                      ce mai trebuie să știe telefoanele despre prezentarea categoriei `i`
 *   view(room), mine(room, id)           ce mai văd toți; ce mai vede doar `id`
 *   pick(room, id, msg, now), check(room, now), leave(room, id)   votul de dinaintea rundei, la Maraton
 *   contests                             câte contestații poate deschide un jucător într-o rundă
 *   pool(room)                           câte categorii are de unde alege votul
 *   auto                                 prezentarea se încheie singură, fără „Vezi clasamentul”
 *   seal(room)                           ce se socotește după ultimul vot al rundei, o singură dată; întoarce cât se arată (ms) înainte de a merge mai departe
 */
export function roundGame(mode, rules) {
  RULES[mode] = rules;
  return { blank: () => ({ ...blank(), ...rules.fields?.() }), start: startRound, command, expire, check, leave, keeps, conclude, view, seat, mine, pool: rules.pool };
}

/** Ce ține doar de partida curentă. */
const blank = () => ({
  round: 0,
  categories: CATEGORIES.map((c) => c.id),
  letter: null,
  startedAt: null,
  deadline: null,
  stoppedBy: null,
  accepted: {}, // categorie → id-uri necunoscute dicționarului, acceptate prin vot până la finalul partidei
  contests: [], // contestațiile rundei, în ordine: { cat, id, by, result } și, la o unire, `into`; prima fără result se votează acum
  ballots: {}, // jucător → vot, doar pentru contestația curentă; nu se publică
  ready: [],
  answers: {}, // participanții rundei curente → răspunsuri; privat până la results
  times: {}, // jucător → { seen, at: { categorie: ms de la începutul rundei } }, ultima modificare a răspunsului
  locked: [],
  final: [],
  results: null,
  reveal: null, // prezentarea rezultatelor: { i: categoria, at: când începe, bonus: are un răspuns de 20 }; null după ultima categorie
  standings: null,
});

function startRound(room, now) {
  if (online(room).length < MIN_PLAYERS) return { error: `E nevoie de minimum ${MIN_PLAYERS} jucători conectați.` };
  if (!room.round) room.game = newGame(now, room.mode);
  else if (room.game) archive(room);
  const { deal, empty = () => ({}), times = () => ({ seen: 0, at: {} }) } = rulesOf(room), sheets = (f) => Object.fromEntries(active(room).map((p) => [p.id, f()]));
  Object.assign(room, {
    seq: room.seq + 1,
    round: room.round + 1,
    startedAt: null,
    stoppedBy: null,
    answers: sheets(empty),
    times: sheets(times),
    contests: [], ballots: {}, ready: [], locked: [], final: [], results: null, reveal: null, standings: null,
  });
  deal(room, now);
}

/** Două scrieri cu același sens (spații, majuscule, diacritice) nu schimbă timpul răspunsului. */
const sense = (v) => toKey(v) || (v ?? "").trim();

/** `span(cat)`: între ce momente ale rundei (ms) se poate scrie la o categorie. */
export function saveAnswers(room, id, { answers: raw, at }, now, span = () => [-Infinity, Infinity]) {
  if (!room.answers[id] || room.locked.includes(id) || !raw || typeof raw !== "object") return;
  const old = room.answers[id], time = room.times[id], elapsed = Math.max(0, now - room.startedAt);
  room.answers[id] = Object.fromEntries(room.categories.map((cat) => {
    const value = String(raw[cat] ?? "").slice(0, MAX_ANSWER);
    // Telefonul știe clipa exactă a tastării; o acceptăm doar între salvarea precedentă și acum.
    if (sense(value) !== sense(old[cat])) {
      const [from, to] = span(cat), typed = Number.isFinite(at?.[cat]) ? at[cat] : elapsed;
      if (now - room.startedAt < from || elapsed > to + LATE_MS) return [cat, old[cat] ?? ""];
      time.at[cat] = Math.round(Math.min(elapsed, to, Math.max(time.seen, from, typed)));
    }
    return [cat, value];
  }));
  time.seen = elapsed;
}

/** Mesajul „answers” al unui joc cu un câmp pe categorie. */
export function takeAnswers(room, id, msg, now, ticked, span) {
  const before = countFilled(room.answers[id]);
  if (["playing", "grace", "collecting"].includes(room.phase)) saveAnswers(room, id, msg, now, span);
  if (closeAnswers(room, id, msg, now)) return;
  return { quiet: !ticked && countFilled(room.answers[id]) === before };
}

/** Ultimul mesaj al unui jucător, după strângere: rezultatele vin imediat ce au răspuns toți cei conectați. */
export function closeAnswers(room, id, msg, now) {
  if (room.phase !== "collecting" || !msg.final || !room.answers[id] || room.final.includes(id)) return false;
  room.final.push(id);
  scoreIfComplete(room, now);
  return true;
}

export function collect(room, now) {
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
  const cells = judge(room, room[WORDS]);
  const order = {}; // cum apar jucătorii la fiecare categorie: în ordinea în care au terminat, cei fără răspuns la urmă
  for (const [cat, row] of Object.entries(cells)) {
    if (Array.isArray(Object.values(row)[0])) { // Maraton: fiecare răspuns din listă are clipa lui
      for (const [id, list] of Object.entries(row)) list.forEach((c, i) => { c.ms = room.times[id].at[i]; });
      continue;
    }
    for (const [id, c] of Object.entries(row)) c.ms = c.status === "empty" ? null : room.times[id].at[cat];
    order[cat] = Object.keys(row).sort((a, b) => (row[a].ms ?? Infinity) - (row[b].ms ?? Infinity) || 0);
  }
  room.results = {
    letter: room.letter,
    letters: room.letters ?? undefined, // doar unde fiecare categorie are litera ei
    stoppedBy: byId(room, room.stoppedBy)?.name ?? null,
    players: active(room).filter((p) => p.id in room.answers).map(({ id, name, char }) => ({ id, name, char, total: 0 })),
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
const present = (room, i, at) => ({
  i, at, bonus: entriesOf(room.results.cells, room.categories[i]).some(([, c]) => c.points === 20), ...rulesOf(room).reveal?.(room, i),
});

const inResults = (room, id) => Boolean(room.results?.players.some((p) => p.id === id));

/** Recalculează runda și clasamentul. La scor se adaugă doar diferența, deci se poate apela oricând. */
function settle(room) {
  const { results } = room, totals = scoreCells(results.cells, room.mode);
  rulesOf(room).score?.(results, totals);
  for (const p of results.players) {
    const player = room.players.find((x) => x.id === p.id);
    if (player) player.score += totals[p.id] - p.total;
    p.total = totals[p.id];
  }
  const sorted = room.players.filter((p) => (!p.left && !p.watching) || inResults(room, p.id)).sort((a, b) => b.score - a.score);
  room.standings = sorted.map(({ id, name, char, score }) => ({
    id, name, char, score, rank: 1 + sorted.filter((x) => x.score > score).length,
  }));
}

/** O categorie poate fi contestată după ce a fost prezentată complet. */
function isPresented(room, cat, now) {
  if (!room.reveal) return true;
  const { i, at } = room.reveal, k = room.categories.indexOf(cat);
  return k < i || (k === i && now >= at + lengthOf(room.reveal, room.results.players.length));
}

const currentContest = (room) => room.contests.find((c) => !c.result);

/** Răspunsurile hotărâte de un vot, cu autorii lor: același răspuns, fără cele scrise exact ca în dicționar („Alba Iullia”, dar nu și „Alba Iulia”). */
const contested = (room, { cat, id }) => entriesOf(room.results.cells, cat).filter(([, c]) => c.id === id && canContest(c));

/** Participanții rundei care nu au dat răspunsul contestat. La o unire votează toți: în trei jucători, altfel n-ar mai avea cine. */
function voters(room, contest) {
  if (contest.into) return room.results.players.filter((p) => byId(room, p.id)).map((p) => p.id);
  const authors = contested(room, contest).map(([id]) => id);
  return room.results.players.filter((p) => byId(room, p.id) && !authors.includes(p.id)).map((p) => p.id);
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
  if (contest.into) return void (yes > no && merge(room, contest));
  const same = contested(room, contest).map(([, c]) => c);
  if (!same.length) return; // contestație deschisă înainte ca răspunsurile din dicționar să fie protejate
  for (const c of same) c.voted = yes > no;
  const others = (room.accepted[cat] ?? []).filter((x) => x !== id);
  if (yes < no) room.accepted[cat] = others;
  else if (same[0].status === "unknown") {
    room.accepted[cat] = [...others, id];
    room.proposals.push({ category: cat, id, name: same[0].value.trim(), voted: true, game: room.game?.id, n: room.round, forms: same.map((c) => c.value.trim()) });
  }
  settle(room);
}

/** Telepatie: cere votul pentru două răspunsuri diferite care ar însemna același lucru. Rămâne cel din dicționar; celălalt devine numele lui. */
function askMerge(room, by, { cat, id, into }, now) {
  const row = entriesOf(room.results.cells, cat).map(([, c]) => c), found = [id, into].map((x) => row.find((c) => c.id === x && ["valid", "corrected", "unknown"].includes(c.status)));
  if (!found.every(Boolean) || rootOf(found[0]) === rootOf(found[1])) return;
  const [from, to] = inDictionary(found[0]) && !inDictionary(found[1]) ? found.reverse() : found;
  if (room.contests.some((c) => c.into && [c.id, c.into].sort().join() === [from.id, to.id].sort().join())) return; // deja votată în runda asta
  room.contests.push({ cat, id: from.id, into: to.id, by, result: null });
  room.ready = [];
  runVotes(room, now);
}
/** Unirea doar adaugă potriviri: niciun răspuns din dicționar nu devine greșit. Ce nu era în dicționar trece și ajunge la administrator, ca alias. */
function merge(room, { cat, id, into }) {
  const row = entriesOf(room.results.cells, cat).map(([, c]) => c), roots = [id, into].map((x) => rootOf(row.find((c) => c.id === x)));
  const group = row.filter((c) => c.id != null && roots.includes(rootOf(c))), entity = group.find((c) => c.status !== "unknown" && !c.agreed);
  for (const c of group) {
    c.same = roots[1];
    if (c.status === "unknown" && !c.voted) c.voted = true;
  }
  for (const key of new Set(group.filter((c) => c.status === "unknown").map((c) => c.id))) {
    const forms = group.filter((c) => c.id === key).map((c) => c.value.trim());
    room.proposals.push({ category: cat, id: key, name: forms[0], voted: true, game: room.game?.id, n: room.round, forms, alias: entity && { id: entity.id, name: entity.name } });
  }
  settle(room);
}

/** Runda s-a încheiat: intră în fișa partidei, iar necunoscutele pe care nu le-a contestat nimeni devin propuneri. */
function archive(room) {
  addRound(room.game, room);
  const found = new Map(), count = {};
  for (const cat in room.results.cells) for (const [player, c] of entriesOf(room.results.cells, cat)) {
    if (!c.provisional || c.voted !== undefined || c.repeat || c.id.length > 40 || !/[a-z]{3}/.test(c.id)) continue;
    if ((count[player] = (count[player] ?? 0) + 1) > SUGGESTIONS) continue;
    const at = `${cat} ${c.id}`, name = c.value.trim();
    if (!found.has(at)) found.set(at, { category: cat, id: c.id, name, voted: false, game: room.game.id, n: room.round, forms: [] });
    found.get(at).forms.push(name);
  }
  room.proposals.push(...found.values());
}

/** Runda următoare sau, după ultima, podiumul. */
function advance(room, now) {
  if (room.reveal) return { error: "Întâi se prezintă toate categoriile." };
  if (currentContest(room)) return { error: "Se așteaptă încheierea contestațiilor." };
  if (room.deadline) return { error: "O clipă, se adună punctele." };
  const show = rulesOf(room).seal?.(room);
  if (show) { settle(room); room.deadline = now + show; return; }
  if (!isLastRound(room)) return startRound(room, now);
  finish(room, now);
}
/** Prezentarea care se încheie singură nu mai așteaptă gazda. */
function endReveal(room, now) {
  if (room.reveal && rulesOf(room).auto && isPresented(room, room.categories[room.reveal.i], now)) room.reveal = null;
}

const isLastRound = (room) => room.settings.rounds > 0 && room.round >= room.settings.rounds;

/** Punctajul e definitiv: partida intră o singură dată la salvat. */
function finish(room, now) {
  if (room.game) {
    if (rulesOf(room).seal?.(room)) settle(room);
    archive(room);
    room.saves.push(closeGame(room.game, room, now));
    room.game = null;
  }
  room.deadline = null;
  room.phase = "finished";
}

/** Toate rundele s-au jucat, dar s-a plecat fără „Gata”: partida e încheiată, nu abandonată. */
function conclude(room, now) {
  if (room.phase !== "results") return;
  runVotes(room, now);
  if (isLastRound(room) && !currentContest(room)) finish(room, now);
}

/** Întoarce true dacă au fost toți gata și jocul a mers mai departe. */
function advanceIfReady(room, now) {
  if (room.phase !== "results" || !room.ready.length) return false;
  const waiting = active(room).some((p) =>
    !room.ready.includes(p.id) && (p.offlineSince == null || now - p.offlineSince < READY_OFFLINE_MS));
  return !waiting && !advance(room, now)?.error;
}

/** Cineva a plecat, s-a deconectat sau a trecut timpul: mergem mai departe dacă nu mai e pe cine aștepta. */
function check(room, now) {
  rulesOf(room).check?.(room, now);
  scoreIfComplete(room, now);
  if (room.phase === "results") runVotes(room, now);
  return advanceIfReady(room, now);
}

/** Termenul fazei curente a trecut. */
function expire(room, now) {
  if (room.phase === "collecting") finishRound(room, now);
  else if (room.phase !== "results") rulesOf(room).expire(room, now);
  else if (currentContest(room)) runVotes(room, now);
  else { room.deadline = null; advance(room, now); } // s-au văzut și seriile
}

function leave(room, id) {
  rulesOf(room).leave?.(room, id);
  delete room.answers[id];
  room.ready = room.ready.filter((x) => x !== id);
}
/** Cine are puncte sau apare în rezultate își păstrează locul și după ce iese. */
const keeps = (room, p) => Boolean(p.score) || inResults(room, p.id);

/** Comenzile din timpul partidei. Întoarce { error }, { quiet: true } (doar salvare) sau nimic. */
function command(room, id, msg, now, ticked) {
  if (["answers", "stop"].includes(msg.t)) return rulesOf(room).play(room, id, msg, now, ticked);
  if (msg.t === "pick") return rulesOf(room).pick?.(room, id, msg, now);

  if (["ready", "contest", "vote"].includes(msg.t)) {
    if (room.phase !== "results" || (room.deadline && !currentContest(room))) return;
    endReveal(room, now);
    const current = currentContest(room);
    if (msg.t === "ready") {
      if (room.reveal) return;
      if (current) return { error: "Se așteaptă încheierea contestațiilor." };
      if (!room.ready.includes(id)) room.ready.push(id);
      advanceIfReady(room, now);
    } else if (msg.t === "contest") {
      const { cat, id: answer } = msg, { contests: most = Infinity } = rulesOf(room);
      if (!inResults(room, id)) return { error: "Doar participanții rundei pot contesta." };
      if (!room.categories.includes(cat) || typeof answer !== "string") return;
      if (!isPresented(room, cat, now)) return { error: "Poți contesta după ce apar toate răspunsurile." };
      const mine = room.contests.filter((c) => c.by === id).length;
      if (msg.into !== undefined) return rulesOf(room).seal && mine < most ? askMerge(room, id, msg, now) : { error: `Poți pune la vot cel mult ${most} răspunsuri pe rundă.` };
      const cells = entriesOf(room.results.cells, cat).map(([, c]) => c).filter((c) => c.id === answer);
      if (!cells.length) return;
      if (!cells.some(canContest)) return { error: cells.some(inDictionary) ? "Răspunsul e confirmat de dicționar și nu poate fi contestat." : "Acest răspuns nu poate fi contestat." };
      if (room.contests.some((c) => c.cat === cat && c.id === answer && !c.into)) return; // deja contestat în această rundă
      if (mine >= most) return { error: `Poți pune la vot cel mult ${most} răspunsuri pe rundă.` };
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
  if (room.phase !== "results") return;
  endReveal(room, now);
  if (msg.t === "start") return advance(room, now);
  if (msg.t === "next" && room.reveal?.i === msg.i) {
    if (currentContest(room)) return { error: "Se așteaptă încheierea contestațiilor." };
    if (!isPresented(room, room.categories[msg.i], now)) return;
    room.reveal = msg.i + 1 < room.categories.length ? present(room, msg.i + 1, now + NEXT_MS) : null;
  } else if (msg.t === "end") {
    if (room.reveal) return;
    if (currentContest(room)) return { error: "Se așteaptă încheierea contestațiilor." };
    finish(room, now);
  }
}

/** Răspunsul din dicționar pe care `id` vrea să îl raporteze, sau null; `k`: al câtelea din lista lui `of`, la Maraton. Nu schimbă nimic în cameră. */
export function reportOf(room, id, { seq, cat, of, k = 0, reason, note = "" }, now) {
  const player = byId(room, id);
  if (!player || seq !== room.seq || !inResults(room, of) || !room.categories.includes(cat) || !Object.hasOwn(REASONS, reason)) return null;
  if (typeof note !== "string" || note.length > MAX_NOTE) return null;
  const { cells, letter, letters } = room.results, cell = [cells[cat][of]].flat()[k];
  return cell && inDictionary(cell) && isPresented(room, cat, now) ? { cat, letter: cell.letter ?? letters?.[cat] ?? letter, reason, note: (reason === "other" && note.replace(/\s+/g, " ").trim()) || null, cell, player } : null;
}

/** Ce văd toți jucătorii din partidă. Nu conține răspunsuri, voturi, autorii contestațiilor sau litera înainte de start. */
function view(room) {
  const contest = currentContest(room);
  return {
    round: room.round,
    categories: room.categories,
    letter: room.phase === "starting" ? null : room.letter,
    startedAt: room.startedAt,
    deadline: room.phase === "starting" ? null : room.deadline,
    stoppedBy: room.stoppedBy,
    contests: room.contests.map(({ by, ...c }) => c),
    vote: contest ? { n: room.contests.indexOf(contest), voters: voters(room, contest), cast: Object.keys(room.ballots).length } : null,
    results: room.results,
    reveal: room.reveal,
    standings: room.standings,
    ...rulesOf(room).view?.(room),
  };
}
const seat = (room, p) => ({
  inRound: p.id in room.answers,
  filled: countFilled(room.answers[p.id]),
  locked: room.locked.includes(p.id),
  ready: room.ready.includes(p.id),
});
/** Ce vede doar jucătorul `id`. */
const mine = (room, id) => ({ voted: id in room.ballots, ...rulesOf(room).mine?.(room, id) });
