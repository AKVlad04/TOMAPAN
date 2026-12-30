// Cucerește alfabetul: toți scriu deodată, iar primul răspuns bun pe o literă o ia până la finalul rundei.
import { ALPHABET, CONQUEST } from "../../public/shared/knockout.js";
import { initialOf, writtenAs } from "../validation.js";
import { WORDS, extraOf } from "../words.js";
import { byPoints, enroll, knockout, newRound, record, scoreOf, settle, taken, use } from "./knockout.js";
import { startsOf } from "./supravietuire.js";

const LATE_MS = 350; // cât mai poate întârzia pe drum un răspuns trimis la timp
const RESULT_MS = 9000;
const ENOUGH = 3; // atâtea răspunsuri uzuale are orice literă de pe tablă
/** La categoriile din M2, literele cu destule răspunsuri în lista de răspunsuri uzuale (test/m0-answers.json). */
const COMMON = { tari: "ABCDEFGIKLMNPRSTUV", orase: "ABCDFHKLMNOPRST", munti: "ABCEGHLMOPRSTV", ape: "ABCDEGILMNOPRSTV", plante: "ABCFGHILMNOPRSTUVZ", animale: "ABCDEFGHIJLMNOPRSTUV", nume: "ACDEFGIKLMNOPRSTV" };
export const boardOf = (cat) => startsOf(cat, ENOUGH, COMMON).sort();

function close(room, now) {
  room.done++;
  settle(room, now, { kind: "gata", out: [] }, RESULT_MS);
}

export const alfabet = knockout("alfabet", {
  ids: ALPHABET,
  // owners: literă → { by, name }
  fields: () => ({ done: 0, limit: 0, board: [], owners: {} }),
  begin: (room) => { room.done = 0; },
  next(room, now) {
    enroll(room);
    room.round = room.done; // o rundă întreruptă se reia
    newRound(room, now);
  },
  deal(room) { Object.assign(room, { board: boardOf(room.categories[0]), owners: {}, limit: CONQUEST.ms, deadline: room.startedAt + CONQUEST.ms + LATE_MS }); },

  may: () => true,
  /** Camera judecă mesajele unul câte unul, deci între verificare și cucerire nu mai încape nimeni. */
  answer(room, id, c, now) {
    const [cat] = room.categories, extra = extraOf(room[WORDS], cat), letter = initialOf(cat, c.value, c, extra), owner = room.owners[letter], old = taken(room, c);
    if (!room.board.includes(letter)) return { why: "off", letter };
    if (owner) return { why: "taken", letter, by: owner.by };
    if (old) return { why: "used", by: old.by };
    const name = writtenAs(cat, letter, c.value, c, extra);
    record(room, id, c, Math.min(now - room.startedAt, room.limit), { points: CONQUEST.points });
    use(room, id, { ...c, name });
    room.owners[letter] = { by: id, name };
    if (Object.keys(room.owners).length === room.board.length) close(room, now);
  },
  expire: close,
  ...byPoints,

  view: ({ limit, board, owners }) => ({ limit, board, owners }),
  seat: (room, id) => ({ score: scoreOf(room, id), letters: Object.values(room.owners).filter((o) => o.by === id).length }),
});
