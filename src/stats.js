// Statisticile și istoricul unui cont, citite din D1. Contează doar partidele duse la capăt (outcome completat).
import { CATEGORIES, ENOUGH } from "../public/shared/rules.js";

const PAGE = 20;
const MINE = "FROM game_players p JOIN games g ON g.id = p.game_id";
const DONE = "p.user_id = ?1 AND p.outcome IS NOT NULL";
const COUNTED = `${DONE} AND g.mode = 'classic'`; // cariera, literele și stilul sunt ale Clasicului; celelalte jocuri au regulile și cifrele lor

export async function readStats(db, user) {
  const all = await db.batch([
    `SELECT g.id, g.ended_at AS at, p.score, p.rounds, p.rank, p.outcome ${MINE} WHERE ${COUNTED} ORDER BY g.ended_at, g.id`,
    `SELECT r.letter, a.cat, COUNT(*) AS n, SUM(a.points > 0) AS correct, SUM(a.status = 'empty') AS empty, SUM(a.points) AS points,
        SUM(a.ms) AS ms, COUNT(a.ms) AS timed, SUM(a.points = 20) AS solo, SUM(a.points = 5) AS same, SUM(a.fast) AS fast,
        SUM(MAX(a.points - a.base, 0)) AS gained, SUM(MAX(a.base - a.points, 0)) AS lost
      ${MINE} JOIN game_answers a ON a.game_id = p.game_id AND a.seat = p.seat
        JOIN game_rounds r ON r.game_id = a.game_id AND r.n = a.n
      WHERE ${COUNTED} GROUP BY r.letter, a.cat`,
    `SELECT COUNT(*) AS n ${MINE} JOIN game_rounds r ON r.game_id = p.game_id AND r.stopped_by = p.seat WHERE ${COUNTED}`,
    `SELECT c.outcome, COUNT(*) AS n ${MINE} JOIN game_contests c ON c.game_id = p.game_id AND c.by_seat = p.seat
      WHERE ${COUNTED} GROUP BY c.outcome`,
    `SELECT cat, word, uses FROM (
        SELECT a.cat, COALESCE(MAX(a.name), MIN(a.value)) AS word, COUNT(*) AS uses,
          ROW_NUMBER() OVER (PARTITION BY a.cat ORDER BY COUNT(*) DESC, MAX(g.ended_at) DESC, a.key) AS place
        ${MINE} JOIN game_answers a ON a.game_id = p.game_id AND a.seat = p.seat
        WHERE ${COUNTED} AND a.points > 0 GROUP BY a.cat, a.key)
      WHERE place <= 3 ORDER BY cat, place`,
    `SELECT g.id, g.ended_at AS at, r.n, r.letter, SUM(a.points) AS score ${MINE} JOIN game_answers a ON a.game_id = p.game_id AND a.seat = p.seat
        JOIN game_rounds r ON r.game_id = a.game_id AND r.n = a.n
      WHERE ${COUNTED} GROUP BY g.id, r.n ORDER BY score DESC, at LIMIT 1`,
    `SELECT g.mode, COUNT(*) AS games, SUM(p.outcome = 'win') AS wins, AVG(p.score) AS average, MAX(p.score) AS record,
        SUM((SELECT COUNT(*) FROM game_answers a WHERE a.game_id = p.game_id AND a.seat = p.seat AND a.points = 10)) AS tens,
        SUM((SELECT SUM(a.bonus) FROM game_answers a WHERE a.game_id = p.game_id AND a.seat = p.seat)) AS bonus,
        SUM((SELECT COUNT(*) FROM game_rounds r WHERE r.game_id = p.game_id AND r.stopped_by = p.seat)) AS stops, SUM(p.rank <= 2) AS finals,
        SUM((SELECT SUM(a.fast) FROM game_answers a WHERE a.game_id = p.game_id AND a.seat = p.seat)) AS fast
      ${MINE} WHERE ${DONE} AND g.mode <> 'classic' GROUP BY g.mode`,
  ].map((sql) => db.prepare(sql).bind(user)));
  return summarize(...all.map((r) => r.results));
}

const add = (rows) => {
  const t = { n: 0, correct: 0, empty: 0, points: 0, ms: 0, timed: 0, solo: 0, same: 0, fast: 0, gained: 0, lost: 0 };
  for (const row of rows) for (const k in t) t[k] += row[k];
  return t;
};
const ratio = (a, b) => (b ? a / b : null);
/** Un grup de răspunsuri: `average` = puncte pe răspuns, `precision` = corecte din cele completate, `completion` = completate din toate, `time` = ms până la răspuns. */
const measure = (rows) => {
  const { n, correct, empty, points, ms, timed } = add(rows);
  return { n, correct, empty, wrong: n - correct - empty, average: ratio(points, n), precision: ratio(correct, n - empty), completion: ratio(n - empty, n), time: ratio(ms, timed) };
};

export function summarize(games, cells, [stops], contests, words, [bestRound], modes) {
  const count = (outcome) => games.filter((g) => g.outcome === outcome).length;
  const score = games.reduce((s, g) => s + g.score, 0), total = add(cells);
  let streak = 0, bestStreak = 0;
  for (const g of games) bestStreak = Math.max(bestStreak, streak = g.outcome === "win" ? streak + 1 : 0);

  const byCategory = (rows) => Object.fromEntries(CATEGORIES.map(({ id }) => [id, measure(rows.filter((c) => c.cat === id))]));
  const letters = {};
  for (const letter of new Set(cells.map((c) => c.letter))) {
    const rows = cells.filter((c) => c.letter === letter);
    letters[letter] = { ...measure(rows), rounds: Math.max(...CATEGORIES.map(({ id }) => rows.find((c) => c.cat === id)?.n ?? 0)), categories: byCategory(rows) };
  }
  const categories = byCategory(cells);
  // La medii egale decide precizia; dacă și ea e egală, nu există o categorie „cea mai slabă”.
  const rank = (entries) => entries.sort(([, a], [, b]) => b.average - a.average || b.precision - a.precision);
  const order = rank(Object.entries(categories).filter(([, c]) => c.n >= ENOUGH.category));
  const [best, worst] = [order[0], order.at(-1)];
  const differ = best && (best[1].average !== worst[1].average || best[1].precision !== worst[1].precision);

  const outcome = (o) => contests.find((c) => c.outcome === o)?.n ?? 0;
  const [won, lost, tie] = ["won", "lost", "tie"].map(outcome);
  return {
    modes, // celelalte jocuri: { mode, games, wins, average, record, tens: răspunsuri de 10, bonus: puncte din serii sau vieți recuperate, stops: runde încheiate sau pierdute de el, finals: ajuns între primii doi, fast: la Ghicește, din primul indiciu }
    games, wins: count("win"), draws: count("draw"), losses: count("loss"),
    winRate: ratio(count("win"), games.length), average: ratio(score, games.length), perRound: ratio(score, games.reduce((s, g) => s + g.rounds, 0)),
    record: games.reduce((top, g) => (!top || g.score > top.score ? g : top), null),
    bestRound: bestRound ?? null,
    streak, bestStreak,
    total: measure(cells), solo: total.solo, same: total.same, fast: total.fast, gained: total.gained, lost: total.lost,
    categories, letters,
    best: differ ? best[0] : null, worst: differ ? worst[0] : null,
    bestLetter: rank(Object.entries(letters).filter(([, l]) => l.rounds >= ENOUGH.letter))[0]?.[0] ?? null,
    stops: stops.n, contests: { total: won + lost + tie, won, lost, tie },
    words: Object.fromEntries(CATEGORIES.map(({ id }) => [id, words.filter((w) => w.cat === id).map(({ word, uses }) => ({ word, uses }))])),
  };
}

/** Partidele contului, de la cea mai nouă; `before` e ora ultimei partide deja văzute. */
export async function readGames(db, user, before) {
  const { results } = await db.prepare(`SELECT g.id, g.mode, g.ended_at AS at, g.rounds, p.seat, p.score, p.rank, p.outcome,
      (SELECT json_group_array(json_object('seat', seat, 'name', name, 'char', char))
        FROM (SELECT * FROM game_players WHERE game_id = g.id ORDER BY rank IS NULL, rank, score DESC)) AS players
    ${MINE} WHERE p.user_id = ?1 AND g.ended_at < ?2 ORDER BY g.ended_at DESC LIMIT ${PAGE + 1}`).bind(user, before).all();
  return { games: results.slice(0, PAGE).map((g) => ({ ...g, players: JSON.parse(g.players) })), more: results.length > PAGE };
}

/** O partidă întreagă, doar pentru cine a jucat-o din acest cont; altfel null. */
export async function readGame(db, user, id) {
  const mine = await db.prepare("SELECT seat FROM game_players WHERE game_id = ? AND user_id = ?").bind(id, user).first();
  if (!mine) return null;
  const [games, players, rounds, answers, contests, cats] = (await db.batch([
    "SELECT id, mode, ended_at AS at FROM games WHERE id = ?",
    "SELECT seat, name, char, score, rounds, rank, outcome FROM game_players WHERE game_id = ? ORDER BY rank IS NULL, rank, score DESC",
    "SELECT n, letter, stopped_by AS stop FROM game_rounds WHERE game_id = ? ORDER BY n",
    "SELECT n, cat, seat, value, key, name, status, points, bonus FROM game_answers WHERE game_id = ? ORDER BY n, points DESC, ms IS NULL, ms",
    "SELECT n, cat, key, verdict FROM game_contests WHERE game_id = ? ORDER BY n, i",
    "SELECT id, label, art FROM categories WHERE id IN (SELECT cat FROM game_answers WHERE game_id = ?)", // cele adăugate din panou
  ].map((sql) => db.prepare(sql).bind(id)))).map((r) => r.results);
  return { ...games[0], me: mine.seat, players, rounds, answers, contests, cats };
}
