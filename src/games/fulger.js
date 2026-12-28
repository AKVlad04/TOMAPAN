// Fulger: categoriile vin pe rând, câte cinci secunde, fiecare cu litera ei. Trecerea o hotărăște doar ceasul serverului.
import { FLASH_MS, LETTERS } from "../../public/shared/rules.js";
import { addStreaks, pickLetter } from "../scoring.js";
import { collect, roundGame, takeAnswers } from "./rounds.js";

const READY_MS = 3500; // numărătoarea de dinainte, cât se deschide tastatura
const AHEAD_MS = 500; // litera următoare pleacă puțin mai devreme, ca să ajungă la toți înainte de schimbare; telefonul o arată la timp

const span = (room) => (cat) => { const k = room.categories.indexOf(cat); return [k * FLASH_MS, (k + 1) * FLASH_MS]; };

export const fulger = roundGame("fulger", {
  fields: () => ({ letters: null, step: -1 }), // step: ultima categorie a cărei literă e publică

  deal(room, now) {
    Object.assign(room, {
      phase: "playing",
      step: -1,
      letters: Object.fromEntries(room.categories.map((cat) => [cat, pickLetter(LETTERS[room.settings.difficulty], room.usedLetters)])),
      startedAt: now + READY_MS,
      deadline: now + READY_MS - AHEAD_MS,
    });
  },

  expire(room, now) {
    const { startedAt, categories: { length } } = room, end = startedAt + length * FLASH_MS;
    if (now >= end) return collect(room, now);
    room.step = Math.min(length - 1, Math.floor((now + AHEAD_MS - startedAt) / FLASH_MS));
    room.deadline = room.step === length - 1 ? end : startedAt + (room.step + 1) * FLASH_MS - AHEAD_MS;
  },

  play: (room, id, msg, now, ticked) => (msg.t === "answers" ? takeAnswers(room, id, msg, now, ticked, span(room)) : { quiet: true }),
  score: addStreaks,

  reveal: (room, i) => {
    const streak = Math.max(...Object.values(room.results.cells[room.categories[i]]).map((c) => c.streak));
    return { streak: streak > 1 ? streak : 0 };
  },

  view: ({ phase, step, letters, categories }) => ({ step, letters: phase === "playing" ? Object.fromEntries(categories.slice(0, step + 1).map((cat) => [cat, letters[cat]])) : letters }),
});
