// Maraton: o categorie, orice literă, oricâte răspunsuri până expiră timpul. Dicționarul le judecă pe toate la final.
import { CATEGORIES, MAX_ANSWER, MAX_WORDS, countFilled, wavesOf } from "../../public/shared/rules.js";
import { pickLetter } from "../scoring.js";
import { closeAnswers, collect, roundGame } from "./rounds.js";

const READY_MS = 3500; // numărătoarea de dinainte, cu categoria la vedere

export const maraton = roundGame("maraton", {
  fields: () => ({ usedCategories: [] }),
  empty: () => [],
  times: () => ({ at: [] }),
  contests: 3,

  deal(room, now) {
    const { category, seconds } = room.settings;
    room.categories = [category === "mix" ? pickLetter(CATEGORIES.map((c) => c.id), room.usedCategories) : category];
    room.phase = "playing";
    room.startedAt = now + READY_MS;
    room.deadline = room.startedAt + seconds * 1000;
  },

  expire: collect,

  /** `words`: răspunsurile începând cu al `from`-lea. Cele deja primite se sar, deci telefonul le poate retrimite oricând. */
  play(room, id, msg, now, ticked) {
    const list = room.answers[id], { from, words } = msg, before = list?.length;
    if (msg.t !== "answers" || !list || !["playing", "collecting"].includes(room.phase) || now < room.startedAt || room.final.includes(id)) return { quiet: !ticked };
    if (Array.isArray(words) && Number.isInteger(from) && from >= 0 && from <= list.length) {
      for (const word of words.slice(list.length - from)) {
        const value = String(word ?? "").trim().slice(0, MAX_ANSWER);
        if (!value || list.length >= MAX_WORDS) break;
        list.push(value);
        room.times[id].at.push(Math.min(now - room.startedAt, room.settings.seconds * 1000));
      }
    }
    if (closeAnswers(room, id, msg, now)) return;
    return { quiet: !ticked && countFilled(list) === before };
  },

  reveal: (room) => ({ bonus: false, ms: wavesOf(room.results).ms }),
});
