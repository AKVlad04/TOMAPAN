// Fișa unei partide: se strânge în cameră rundă cu rundă și se scrie în D1 o singură dată, la final.
import { entriesOf, isRight } from "../public/shared/rules.js";
import { scoreCells } from "./scoring.js";

const text = (s) => String(s ?? "").trim().toWellFormed(); // tăierea la lungimea maximă poate rupe un emoji

// shortcut: fișa stă în starea camerei (cel mult ~8 KB pe rundă, limita e 2 MB); de mutat pe chei separate dacă apar partide de sute de runde
export const newGame = (now, mode) => ({ id: crypto.randomUUID(), mode, startedAt: now, players: {}, rounds: [], answers: [], contests: [] });

/** Adaugă runda din `room.results`, după ce contestațiile ei s-au încheiat. */
export function addRound(game, room) {
  const n = room.round, { letter, letters, players, cells, order } = room.results;
  const base = structuredClone(cells); // ce punctaj ar fi fost fără voturi
  for (const cat in base) for (const [, c] of entriesOf(base, cat)) { delete c.voted; delete c.same; }
  scoreCells(base, game.mode);

  for (const { id, name, char, total } of players) {
    const p = (game.players[id] ??= { score: 0, rounds: 0, user: null });
    p.score += total;
    p.rounds++;
    Object.assign(p, { name, char, user: room.players.find((x) => x.id === id)?.user ?? p.user });
  }
  // La Fulger, literele categoriilor, în ordinea lor; la Maraton, niciuna.
  game.rounds.push([n, letter ?? Object.values(letters ?? {}).join(""), room.stoppedBy]);
  for (const cat in cells) {
    const before = entriesOf(base, cat), next = {}; // next: câte răspunsuri a dat fiecare până aici, la Maraton
    entriesOf(cells, cat).forEach(([id, c], k) => {
      const fast = order[cat]?.[0] === id && c.status !== "empty", i = (next[id] = (next[id] ?? -1) + 1);
      game.answers.push([id, n, cat, i, text(c.value), c.id, c.name && text(c.name), c.provisional ? "provisional" : c.status, c.points, before[k][1].points, c.bonus ?? 0, c.ms, Number(fast)]);
    });
  }
  room.contests.forEach(({ cat, id, into, by, result: { yes, no } }, i) => {
    const wasRight = !into && entriesOf(base, cat).some(([, c]) => c.id === id && isRight(c));
    const verdict = yes === no ? "tie" : yes > no ? "accepted" : "rejected";
    const outcome = yes === no ? "tie" : (yes > no) === wasRight ? "lost" : "won"; // a câștigat dacă verdictul s-a schimbat
    game.contests.push([n, i, cat, id, verdict, by, outcome]);
  });
}

/** Fișa completă, gata de scris. Au terminat partida cei din clasamentul final; cu mai puțin de doi, nu se clasează nimeni. */
export function closeGame({ players, ...game }, room, now) {
  const final = room.standings.filter((p) => p.id in players);
  const first = final.filter((p) => p.rank === 1).length, users = new Set();
  const seats = [...final, ...Object.keys(players).filter((id) => !final.some((p) => p.id === id)).map((id) => ({ id }))];
  return {
    ...game, endedAt: now, settings: room.settings,
    players: seats.map(({ id, rank }) => {
      const p = players[id], ranked = rank && final.length > 1;
      // Același cont pe două telefoane: contează un singur loc, cel mai bine clasat.
      const user = users.has(p.user) ? null : p.user;
      if (user) users.add(user);
      return [id, user, text(p.name), p.char, p.score, p.rounds, ranked ? rank : null, !ranked ? null : rank > 1 ? "loss" : first > 1 ? "draw" : "win"];
    }),
  };
}

const COLUMNS = {
  players: "seat, user_id, name, char, score, rounds, rank, outcome",
  rounds: "n, letter, stopped_by",
  answers: "seat, n, cat, i, value, key, name, status, points, base, bonus, ms, fast",
  contests: "n, i, cat, key, verdict, by_seat, outcome",
};

/** Totul sau nimic, câte o instrucțiune pe tabel. Se poate repeta oricând: o partidă deja scrisă rămâne neatinsă. */
export async function saveGame(db, game) {
  const many = Object.entries(COLUMNS).map(([table, columns]) => db.prepare(`INSERT INTO game_${table} (game_id, ${columns})
    SELECT ?1, ${columns.split(", ").map((_, i) => `value ->> ${i}`).join(", ")} FROM json_each(?2)`).bind(game.id, JSON.stringify(game[table])));
  try {
    await db.batch([
      db.prepare("INSERT INTO games (id, mode, started_at, ended_at, rounds, settings) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(game.id, game.mode, game.startedAt, game.endedAt, game.rounds.length, JSON.stringify(game.settings)),
      ...many,
    ]);
  } catch (e) {
    if (!/UNIQUE constraint failed: games\.id/.test(e.message)) throw e;
  }
}
