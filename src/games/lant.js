// Lanț: fiecare răspuns începe cu ultima literă a celui dinainte. Cine nu găsește unul la timp rupe lanțul și pierde o viață.
import { CHAIN, LINK } from "../../public/shared/knockout.js";
import { toKey } from "../text.js";
import { follows, writtenAs } from "../validation.js";
import { WORDS, extraOf } from "../words.js";
import { random } from "./ballot.js";
import { after, blankRow, drop, knockout, newRound, record, settle, taken, use } from "./knockout.js";
import { startsOf } from "./supravietuire.js";

const LATE_MS = 350; // cât mai poate întârzia pe drum un răspuns trimis la timp
const BREAK_MS = 4200, OUT_MS = 5000, END_MS = 3800;

/** Ultima literă a unui răspuns; cifrele și semnele de la capăt („Formula 1”) se sar. */
export const lastLetter = (text) => toKey(text).match(/[a-z](?=[^a-z]*$)/)?.[0].toUpperCase();

/** Rândul lui `id`: exact zece secunde de acum. */
function give(room, id, now) {
  room.turn = id;
  room.startedAt = now;
  room.deadline = now + room.limit + LATE_MS;
}
/** Lanțul s-a terminat; în istoric rămâne litera de la care a pornit. */
function close(room, now, event, ms, mark) {
  settle(room, now, { ...event, n: room.used.length, letter: room.letter }, ms, mark);
  room.game.rounds.at(-1)[1] = room.first;
}

export const lant = knockout("lant", {
  ids: CHAIN,
  fields: () => ({ lives: {}, turn: null, first: null, limit: 0 }),
  begin(room) {
    room.lives = Object.fromEntries(room.alive.map((id) => [id, LINK.lives]));
    room.turn = null;
  },
  next: (room, now) => newRound(room, now),
  deal(room) {
    room.first = room.letter = random(startsOf(room.categories[0]));
    room.limit = LINK.ms;
    give(room, room.turn ? after(room, room.alive, room.turn) : random(room.alive), room.startedAt);
  },

  may: (room, id) => room.turn === id,
  answer(room, id, c, now) {
    const old = taken(room, c);
    if (old) return { why: "used", by: old.by };
    const [cat] = room.categories, extra = extraOf(room[WORDS], cat), name = writtenAs(cat, room.letter, c.value, c, extra), letter = lastLetter(name);
    record(room, id, c, Math.min(now - room.startedAt, room.limit));
    use(room, id, { ...c, name });
    room.letter = letter ?? room.letter;
    if (!letter || !follows(cat, letter, room.used.map((u) => u.id), extra)) return close(room, now, { kind: "capat", id, out: [] }, END_MS);
    give(room, after(room, room.alive, id), now);
  },
  expire(room, now) {
    const id = room.turn, left = --room.lives[id], out = left ? [] : [id];
    blankRow(room, id);
    drop(room, out);
    close(room, now, { kind: "rupt", id, left, out }, left ? BREAK_MS : OUT_MS, id);
  },
  /** Cine pleacă la rândul lui îl lasă pe următorul, cu tot timpul. */
  leave(room, id, now) { if (room.phase === "playing" && room.turn === id) give(room, after(room, room.alive, id), Math.max(now, room.startedAt)); },

  view: ({ turn, limit }) => ({ turn, limit }),
  seat: (room, id) => ({ lives: room.lives[id] ?? 0 }),
});
