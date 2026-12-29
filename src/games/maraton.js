// Maraton: jucătorii votează în secret o categorie din trei, apoi scriu oricâte răspunsuri, fără literă, până expiră timpul.
// Faze: choosing → playing → collecting → results. Dicționarul judecă toate răspunsurile la final.
import { CHOICE, MAX_ANSWER, MAX_WORDS, countFilled, wavesOf } from "../../public/shared/rules.js";
import { active } from "../seats.js";
import { WORDS, libraryOf } from "../words.js";
import { ballot } from "./ballot.js";
import { closeAnswers, collect, roundGame } from "./rounds.js";

/** Categoriile din care se poate alege, după regulile gazdei; dacă nu mai rămâne niciuna, toate. */
function poolOf(room) {
  const all = libraryOf(room[WORDS]), open = all.filter((c) => c.active && !room.settings.without?.includes(c.domain));
  return open.length ? open : all;
}
const vote = ballot(CHOICE, poolOf, (room, now) => {
  // Cine a intrat în timpul votului joacă și el runda.
  for (const p of active(room)) { room.answers[p.id] ??= []; room.times[p.id] ??= { at: [] }; }
  room.phase = "playing";
  room.startedAt = now + CHOICE.show + CHOICE.ready;
  room.deadline = room.startedAt + room.settings.seconds * 1000;
});

export const maraton = roundGame("maraton", {
  fields: vote.fields,
  empty: () => [],
  times: () => ({ at: [] }),
  contests: 3,

  deal: vote.open,
  expire: (room, now) => (room.phase === "choosing" ? vote.tally(room, now) : collect(room, now)),
  check: (room, now) => { if (room.phase === "choosing") vote.tally(room, now); },
  leave: vote.leave,
  pick: vote.pick,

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

  view: vote.view,
  mine: vote.mine,
});
