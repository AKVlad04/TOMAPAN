// Telepatie: toți scriu în secret un singur răspuns, iar punctele vin de la cei care s-au gândit la același lucru.
// Faze: choosing → playing → collecting → results (prezentarea, unirile prin vot, apoi seriile perechilor).
import { BALLOT } from "../../public/shared/knockout.js";
import { MIND, groupsOf, mindPlan } from "../../public/shared/rules.js";
import { active } from "../seats.js";
import { ballot, countOf, openCats } from "./ballot.js";
import { collect, roundGame, takeAnswers } from "./rounds.js";

const vote = ballot(BALLOT, (room) => openCats(room), (room, now) => {
  // Cine a intrat în timpul votului joacă și el runda.
  for (const p of active(room)) { room.answers[p.id] ??= {}; room.times[p.id] ??= { seen: 0, at: {} }; }
  room.phase = "playing";
  room.startedAt = now + BALLOT.show + BALLOT.ready;
  room.deadline = room.startedAt + MIND.ms;
});

/**
 * Seriile, după ce s-au încheiat voturile: câte runde la rând s-a potrivit fiecare pereche. O rundă fără potrivire o ia de la zero.
 * Întoarce cât se arată momentul, în ms; se socotesc o singură dată pe rundă.
 */
function seal(room) {
  if (room.sealed) return 0;
  const row = room.results.cells[room.categories[0]], pairs = {};
  for (const ids of groupsOf(row)) for (const a of ids) for (const b of ids) if (a < b) pairs[`${a} ${b}`] = (room.pairs[`${a} ${b}`] ?? 0) + 1;
  const streaks = Object.entries(pairs).filter(([, n]) => n % MIND.every === 0).map(([key, n]) => ({ ids: key.split(" "), n }));
  for (const { ids } of streaks) for (const id of ids) row[id].bonus = (row[id].bonus ?? 0) + MIND.bonus;
  Object.assign(room, { sealed: true, pairs, streaks });
  return streaks.length && 2600 + Math.min(streaks.length, 6) * 500;
}

export const telepatie = roundGame("telepatie", {
  fields: () => ({ ...vote.fields(), pairs: {}, streaks: [], sealed: false }),
  contests: 3,
  auto: true,
  pool: (room) => countOf(room),

  deal(room, now) {
    Object.assign(room, { streaks: [], sealed: false });
    vote.open(room, now);
  },
  expire: (room, now) => (room.phase === "choosing" ? vote.tally(room, now) : collect(room, now)),
  check: (room, now) => { if (room.phase === "choosing") vote.tally(room, now); },
  leave: vote.leave,
  pick: vote.pick,
  play: (room, id, msg, now, ticked) => (msg.t !== "answers" || !room.startedAt || now < room.startedAt ? { quiet: !ticked } : takeAnswers(room, id, msg, now, ticked, () => [0, MIND.ms])),

  reveal: (room, i) => ({ bonus: false, ms: mindPlan(room.results, room.categories[i]).ms }),
  seal,
  score({ cells }, totals) { for (const row of Object.values(cells)) for (const [id, c] of Object.entries(row)) totals[id] += c.bonus ?? 0; },

  view: (room) => ({ ...vote.view(room), streaks: room.streaks }),
  mine: vote.mine,
});
