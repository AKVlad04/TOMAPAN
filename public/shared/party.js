// Party: un turneu din mai multe jocuri, în aceeași cameră. Configurarea, programul și punctele, aceleași pe server și pe telefon.
import { GAMES, playable } from "./games.js";

const ALL = Object.keys(GAMES).filter(playable);
const COUNT = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export const PICKS = ["manual", "random", "vote"];
export const LENGTHS = { rapid: "Rapid", normal: "Normal", lung: "Lung" };
/** Timpii (ms): cât se vede podiumul jocului înaintea clasamentului Party, cât se anunță jocul următor. */
export const PARTY = { least: 3, options: 3, podium: 8000, intro: 4200 };

/** Jocurile de eliminare nu au un număr de runde: după atâtea minute, runda în curs e ultima. */
const CAP = { rapid: 4, normal: 7, lung: 10 }, CAPPED = ["bomba", "supravietuire", "ultimul", "lant"];
export const capOf = (mode, length) => (CAPPED.includes(mode) ? CAP[length] : null);
/** Setările fiecărui joc, pe durate, și cât ține cam o partidă (minute). Ce lipsește rămâne la valoarea obișnuită; nimic nu e fără limită. */
const LENGTH = {
  classic: { minutes: [5, 7, 12], rapid: { rounds: 3, seconds: 30, grace: 3 }, normal: { rounds: 3 }, lung: { rounds: 5, seconds: 90 } },
  fulger: { minutes: [2, 4, 6], rapid: { rounds: 1 }, normal: { rounds: 2 }, lung: { rounds: 3 } },
  unic: { minutes: [3, 6, 10], rapid: { format: "una", rounds: 5, seconds: 20, grace: 3 }, normal: { rounds: 3 }, lung: { rounds: 5 } },
  maraton: { minutes: [2, 4, 7], rapid: { rounds: 1 }, normal: { rounds: 2 }, lung: { rounds: 3, seconds: 90 } },
  bomba: { minutes: [2, 4, 6], rapid: { lives: 1 }, normal: { lives: 2 }, lung: { lives: 3 } },
  supravietuire: { minutes: [3, 4, 5] },
  ultimul: { minutes: [3, 4, 5] },
  telepatie: { minutes: [2, 3, 5], rapid: { rounds: 3 }, normal: { rounds: 5 }, lung: { rounds: 7 } },
  lant: { minutes: [4, 5, 7] },
  // La Licitația și Alfabet o rundă ține peste două minute: aici sunt mai puține decât poate alege gazda într-o partidă obișnuită.
  licitatie: { minutes: [5, 8, 13], rapid: { rounds: 2 }, normal: { rounds: 3 }, lung: { rounds: 5 } },
  alfabet: { minutes: [3, 5, 8], rapid: { rounds: 1 }, normal: { rounds: 2 }, lung: { rounds: 3 } },
  ghiceste: { minutes: [3, 5, 7], rapid: { rounds: 3 }, normal: { rounds: 5 }, lung: { rounds: 7 } },
};
export const rulesOf = (mode, length) => ({ ...Object.fromEntries(Object.entries(GAMES[mode].settings).map(([k, s]) => [k, s.default])), ...LENGTH[mode][length] });
/** Cât ține cam tot turneul, în minute, rotunjit la cinci; între jocuri trece cam un minut. */
export function minutesOf({ count, pick, length, games, list }) {
  const pool = pick === "manual" && list.length ? list : games, at = Object.keys(LENGTHS).indexOf(length);
  return Math.max(5, Math.round((count * (1 + pool.reduce((n, mode) => n + LENGTH[mode].minutes[at], 0) / pool.length)) / 5) * 5);
}

/** `games`: jocurile din care se trage la sorți sau se votează; `list`: cele alese de gazdă, în ordinea lor. */
export const partyDefaults = () => ({ count: 5, pick: "random", length: "normal", games: [...ALL], list: [] });
const modes = (v) => Array.isArray(v) && new Set(v).size === v.length && v.every((m) => ALL.includes(m));
/** Aplică peste `old` doar valorile bune din `next`. */
export function configure(old, next) {
  const s = { ...old };
  if (COUNT.includes(next?.count)) s.count = next.count;
  if (PICKS.includes(next?.pick)) s.pick = next.pick;
  if (Object.hasOwn(LENGTHS, next?.length)) s.length = next.length;
  if (modes(next?.games) && next.games.length >= PARTY.least) s.games = [...next.games];
  if (modes(next?.list)) s.list = [...next.list];
  return s;
}
export { COUNT, ALL as MODES };

export const fits = (mode, n) => n >= GAMES[mode].players[0] && n <= GAMES[mode].players[1];
/** Ce se poate juca în `n`: { games, count } sau { error }. Jocurile nepotrivite ies singure; turneul se scurtează dacă rămân prea puține. */
export function planOf({ count, pick, games, list }, n) {
  const chosen = pick === "manual" ? list.slice(0, count) : games, missing = count - chosen.length;
  if (missing > 0) return { error: missing === 1 ? "Mai alege un joc" : `Mai alege ${missing} jocuri` };
  const open = chosen.filter((mode) => fits(mode, n));
  return open.length < PARTY.least ? { error: `Prea puține jocuri merg în ${n}` } : { games: open, count: Math.min(count, open.length) };
}

/** Punctele unui joc cu `n` participanți: n, n−1, … 1 după loc; cei la egalitate împart media locurilor. `ranking`: [{ id, rank }], fără cine a abandonat. */
export function pointsOf(ranking, n) {
  const points = {};
  for (const { id, rank } of ranking) {
    const above = ranking.filter((p) => p.rank < rank).length, same = ranking.filter((p) => p.rank === rank).length;
    points[id] = n - above - (same - 1) / 2;
  }
  return points;
}
/** Clasamentul Party după jocurile date: { id, points, rank }; la egalitate, același loc. Ordinea din cameră desparte doar afișarea. */
export function standingsOf(ids, games) {
  const all = ids.map((id) => ({ id, points: games.reduce((sum, g) => sum + (g.points[id] ?? 0), 0) }));
  return all.map((p) => ({ ...p, rank: 1 + all.filter((x) => x.points > p.points).length })).sort((a, b) => a.rank - b.rank);
}
