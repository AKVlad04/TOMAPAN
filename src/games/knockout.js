// Partea comună a jocurilor judecate pe loc: cine mai e în joc, răspunsurile, runda următoare, spectatorii și clasamentul după ordinea ieșirii.
// Licitația, Cucerește alfabetul și Ghicește merg pe același motor, dar nu elimină pe nimeni: se termină după numărul de runde și clasează după puncte (vezi byPoints).
// Faze: choosing (votul categoriei) → playing → outcome (ce s-a întâmplat, cât se vede pe ecran) → ... → finished. Contractul cu camera e descris în index.js.
import { MAX_ANSWER, MIN_PLAYERS, isRight } from "../../public/shared/rules.js";
import { BALLOT, ELIGIBLE } from "../../public/shared/knockout.js";
import { closeGame, newGame } from "../history.js";
import { active, byId, online } from "../seats.js";
import { checkNow } from "../validation.js";
import { WORDS, extraOf, infoOf } from "../words.js";
import { anyOf, ballot, countOf, openCats } from "./ballot.js";

const MISSES = 12; // câte răspunsuri necunoscute ale unui jucător ținem minte, ca să le poată propune la final
const RULES = {};
const rulesOf = (room) => RULES[room.mode];

const idsOf = (room) => rulesOf(room).ids ?? ELIGIBLE;
/** Categoriile potrivite jocului, dintre cele lăsate de gazdă. */
export const eligible = (room) => openCats(room, idsOf(room));
const vote = ballot(BALLOT, eligible, (room, now) => launch(room, now, BALLOT.show + BALLOT.ready));

/**
 * Motorul unui joc de eliminare. Ce aduce fiecare:
 *   fields(), begin(room)          câmpurile lui la valorile din lobby; pornirea partidei
 *   next(room, now)                runda următoare, prin newRound(); după `outcome` sau când revine cineva într-o cameră goală
 *   deal(room, now)                categoria e aleasă, iar room.startedAt știut: împarte runda și pune room.deadline
 *   answer(room, id, c, now)       un răspuns corect; întoarce { why } dacă totuși nu se poate folosi
 *   may(room, id)                  dacă jucătorul poate răspunde acum
 *   expire(room, now)              a trecut room.deadline în timpul rundei
 *   leave(room, id, now)           a ieșit un jucător activ, deja scos din room.alive
 *   check(room, now)               s-a schimbat cine e conectat
 *   view(room), seat(room, id)     ce se vede în plus; momentele secrete nu ajung aici
 * și, opțional:
 *   ids                            categoriile lui, dacă nu sunt cele obișnuite
 *   command(room, id, msg, now)    alte mesaje decât răspunsul
 *   over(room), groups(room)       alt final decât ultimul rămas; cum se clasează cei din joc: [[id-uri]], primii întâi
 *   cheers(room, id)               cine poate trimite reacții
 *   mine(room, id)                 ce vede doar `id`
 *   judge(room, id, value, now)    judecă altfel decât după dicționar: { status, why } sau răspunsul bun; schimbă și starea
 */
export function knockout(mode, rules) {
  RULES[mode] = rules;
  return { blank: () => ({ ...blank(), ...rules.fields?.() }), start, command, expire, check, back, leave, keeps, conclude, view, seat, mine, cheers, pool: (room) => countOf(room, idsOf(room)) };
}

const blank = () => ({
  round: 0,
  categories: [],
  pool: [], // categoriile partidei: dicționarul lor administrat se citește de la început, fiindcă răspunsurile se judecă pe loc
  letter: null,
  startedAt: null,
  deadline: null,
  paused: false, // nu mai e nimeni conectat: partida așteaptă
  alive: [],
  out: [], // [[id-uri]] în ordinea ieșirii; cei ieșiți deodată împart locul
  used: [], // răspunsurile acceptate în runda asta: { id, by, name, value }
  event: null, // ce s-a întâmplat la finalul rundei
  misses: {}, // jucător → răspunsuri necunoscute: { cat, id, value, n, sent }
  gameId: null,
  results: null,
  standings: null,
  ...vote.fields(),
});

function start(room, now) {
  if (online(room).length < MIN_PLAYERS) return { error: `E nevoie de minimum ${MIN_PLAYERS} jucători conectați.` };
  room.game = newGame(now, room.mode);
  Object.assign(room, { gameId: room.game.id, out: [], misses: {}, pool: eligible(room).map((c) => c.id), usedCategories: room.usedCategories ?? [] });
  enroll(room);
  rulesOf(room).begin?.(room);
  rulesOf(room).next(room, now);
}

/** Toți cei din cameră sunt în joc. Unde nu se elimină, se cheamă la fiecare rundă: așa intră și cine a venit pe parcurs. */
export function enroll(room) {
  const players = active(room);
  for (const { id, name, char, user } of players) room.game.players[id] ??= { score: 0, rounds: 0, name, char, user };
  room.alive = players.map((p) => p.id);
  room.out = room.out.map((g) => g.filter((id) => !room.alive.includes(id))).filter((g) => g.length); // cine s-a întors nu mai e plecat
}
/** Următorul la rând după `id`, dintre `list`, în ordinea locurilor; merge și dacă `id` tocmai a plecat. */
export function after(room, list, id) {
  const seats = room.players.map((p) => p.id), at = seats.indexOf(id);
  return seats.map((_, k) => seats[(at + 1 + k) % seats.length]).find((x) => list.includes(x));
}

// ---------- runda ----------

/** O rundă nouă: cu votul categoriei sau, dacă primește `cat`, direct la joc după `ready` ms. */
export function newRound(room, now, cat, ready, letter = null) {
  Object.assign(room, { seq: room.seq + 1, round: room.round + 1, startedAt: null, letter, used: [], event: null, choice: null, options: [] });
  if (!cat) return vote.open(room, now);
  room.categories = [cat];
  room.usedCategories.push(cat);
  launch(room, now, ready);
}
function launch(room, now, ready) {
  room.phase = "playing";
  room.startedAt = now + ready;
  for (const id of room.alive) room.game.players[id].rounds++;
  rulesOf(room).deal(room, now);
}
/** O categorie dintre `list` (cele potrivite), nejucată încă; când se termină, oricare în afară de ultimele. */
export function fresh(room, list) {
  const unused = list.filter((c) => !room.usedCategories.includes(c.id)), later = list.filter((c) => !room.usedCategories.slice(-3).includes(c.id));
  return anyOf(unused.length ? unused : later.length ? later : list).id;
}

/** Runda s-a încheiat cu `event`, pe care telefoanele îl arată `ms` milisecunde. `mark`: jucătorul trecut în istoric la rundă (cine a pierdut-o). */
export function settle(room, now, event, ms, mark = null) {
  room.phase = "outcome";
  room.event = { ...event, at: now };
  room.deadline = now + ms;
  room.game.rounds.push([room.round, room.letter ?? "", mark]);
}
/** Ies din joc, toți pe același loc. */
export function drop(room, ids) {
  if (!ids.length) return;
  room.alive = room.alive.filter((id) => !ids.includes(id));
  room.out.push(ids);
}

const text = (s) => String(s ?? "").trim().toWellFormed();
/** Un răspuns bun intră în fișa partidei și la scor. */
export function record(room, id, c, ms, { points = 1, bonus = 0, fast = 0 } = {}) {
  const [cat] = room.categories, i = room.game.answers.filter((a) => a[0] === id && a[1] === room.round).length;
  room.game.answers.push([id, room.round, cat, i, text(c.value), c.id, text(c.name), c.status, points, points, bonus, Math.max(0, Math.round(ms)), fast]);
  room.game.players[id].score += points;
}
/** Runda pierdută fără răspuns, pentru istoric. */
export const blankRow = (room, id) => { room.game.answers.push([id, room.round, room.categories[0], 0, "", null, null, "empty", 0, 0, 0, null, 0]); };

/** Răspunsurile deja date în rundă nu se repetă, nici sub alt nume al aceleiași entități. */
export const taken = (room, c) => room.used.find((u) => u.id === c.id);
export const use = (room, by, { id, name, value }) => { room.used.push({ id, by, name, value }); };

function answer(room, id, { value: raw }, now, ticked) {
  const rules = rulesOf(room), value = typeof raw === "string" ? raw.trim().slice(0, MAX_ANSWER) : "";
  if (!value || room.phase !== "playing" || now < room.startedAt || !room.alive.includes(id) || !rules.may(room, id)) return { quiet: !ticked };
  const [cat] = room.categories, c = { value, ...(rules.judge?.(room, id, value, now) ?? checkNow(cat, room.letter, value, extraOf(room[WORDS], cat))) };
  let no = null;
  if (!isRight(c)) {
    no = { why: c.why ?? (c.status === "invalid" && room.letter ? "letter" : "unknown") };
    if (c.status === "unknown" && !rules.judge) missed(room, id, cat, c);
  } else no = rules.answer(room, id, c, now) ?? null;
  // Motivul vede doar cine a greșit; ceilalți văd că a greșit.
  return no ? { quiet: !ticked && !rules.judge, reply: { t: "judged", ok: false, value, ...no }, cast: { t: "slip", id } } : { reply: { t: "judged", ok: true, value, name: c.name } };
}

/** Ce nu e în dicționar poate fi propus după partidă, dacă lista categoriei nu e completă prin definiție. */
function missed(room, id, cat, { id: key, value }) {
  const list = (room.misses[id] ??= []);
  if (infoOf(room[WORDS], cat)?.kind === "inchisa" || key.length > 40 || !/[a-z]{3}/.test(key) || list.length >= MISSES || list.some((m) => m.cat === cat && m.id === key)) return;
  list.push({ cat, id: key, value, n: room.round, sent: false });
}
function suggest(room, id, i) {
  const m = room.phase === "finished" && room.misses[id]?.[i];
  if (!m || m.sent) return;
  m.sent = true;
  room.proposals.push({ category: m.cat, id: m.id, name: m.value, voted: false, game: room.gameId, n: m.n, forms: [m.value] });
}

// ---------- finalul ----------

/** La o partidă oprită de limita de timp Party rămân mai mulți: întâi cine are mai multe vieți sau runde câștigate. */
function byLives(room) {
  const by = Map.groupBy(room.alive, (id) => { const { lives, wins } = rulesOf(room).seat(room, id); return lives ?? wins ?? 0; });
  return [...by.keys()].sort((a, b) => b - a).map((n) => by.get(n));
}
/** Podiumul: întâi cine a rămas, apoi ceilalți, de la ultimul ieșit la primul. Cine a plecat din cameră are locul pe care l-a pierdut. */
function finish(room, now) {
  let rank = 1;
  room.standings = [...(rulesOf(room).groups?.(room) ?? byLives(room)), ...[...room.out].reverse()].filter((g) => g.length).flatMap((group) => {
    const at = rank;
    rank += group.length;
    return group.map((id) => { const { name, char, score } = room.game.players[id]; return { id, name, char, score, rank: at }; });
  });
  room.saves.push(closeGame(room.game, room, now));
  Object.assign(room, { phase: "finished", game: null, deadline: null, paused: false });
}
/** Jocurile fără eliminări: `room.done` runde încheiate din câte a ales gazda, apoi clasamentul după puncte; cei la egalitate împart locul. */
export const byPoints = {
  over: (room) => room.done >= room.settings.rounds,
  groups(room) {
    const by = Map.groupBy(room.alive, (id) => room.game.players[id].score);
    return [...by.keys()].sort((a, b) => b - a).map((score) => by.get(score));
  },
};
/** Punctele adunate de un jucător până acum. */
export const scoreOf = (room, id) => room.game?.players[id]?.score ?? 0;
const over = (room) => room.alive.length <= 1 || Boolean(rulesOf(room).over?.(room));
const conclude = (room, now) => { if (room.game && over(room)) finish(room, now); };

function expire(room, now) {
  // Fără nimeni conectat, partida stă pe loc în loc să elimine pe toată lumea.
  if (!online(room).length) return Object.assign(room, { deadline: null, paused: true });
  if (room.phase === "choosing") vote.tally(room, now);
  else if (room.phase === "playing") rulesOf(room).expire(room, now);
  else if (over(room) || now >= (room.until ?? Infinity)) finish(room, now); // until: limita de timp dintr-un turneu Party
  else rulesOf(room).next(room, now);
}
/** A revenit cineva: partida oprită continuă cu o rundă nouă; viețile și scorul rămân. */
function back(room, now) {
  if (!room.paused) return;
  room.paused = false;
  if (over(room)) finish(room, now);
  else rulesOf(room).next(room, now);
}
function check(room, now) {
  if (!room.game || room.paused) return false;
  const { phase, seq } = room;
  if (over(room) && phase !== "outcome") finish(room, now);
  else if (phase === "choosing" && online(room).length) vote.tally(room, now);
  else if (phase === "playing") rulesOf(room).check?.(room, now);
  return room.phase !== phase || room.seq !== seq;
}

function leave(room, id, now) {
  vote.leave(room, id);
  if (!room.game || !room.alive.includes(id) || over(room)) return;
  drop(room, [id]);
  if (!over(room) && !room.paused) rulesOf(room).leave?.(room, id, now);
}
/** Cine a jucat își păstrează locul în clasament și după ce iese. */
const keeps = (room, p) => Boolean(room.game?.players[p.id]);
/** Reacțiile din tribună: ale celor eliminați și ale celor intrați pe parcurs. */
const cheers = (room, id) => Boolean(room.game) && (!room.alive.includes(id) || Boolean(rulesOf(room).cheers?.(room, id)));

function command(room, id, msg, now, ticked) {
  if (msg.t === "answer") return answer(room, id, msg, now, ticked);
  if (msg.t === "pick") return vote.pick(room, id, msg, now);
  if (msg.t === "propose") return suggest(room, id, msg.i);
  return rulesOf(room).command?.(room, id, msg, now) ?? { quiet: !ticked };
}

/** Termenul se publică doar la vot: la Bomba e secretul jocului, iar în rest telefonul are startedAt și durata. */
const view = (room) => ({
  round: room.round,
  match: room.gameId,
  categories: room.categories,
  letter: room.letter,
  startedAt: room.startedAt,
  deadline: room.phase === "choosing" ? room.deadline : null,
  alive: room.alive,
  used: room.used.map(({ by, name, value }) => ({ by, name, value })),
  event: room.event,
  standings: room.standings,
  ...vote.view(room),
  ...rulesOf(room).view(room),
});
const seat = (room, p) => ({ alive: room.alive.includes(p.id), ...rulesOf(room).seat(room, p.id) });
const mine = (room, id) => ({ ...vote.mine(room, id), ...rulesOf(room).mine?.(room, id), misses: room.phase === "finished" ? (room.misses[id] ?? []).map(({ cat, value, sent }) => ({ cat, value, sent })) : [] });
