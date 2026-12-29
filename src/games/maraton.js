// Maraton: jucătorii votează în secret o categorie din trei, apoi scriu oricâte răspunsuri, fără literă, până expiră timpul.
// Faze: choosing → playing → collecting → results. Dicționarul judecă toate răspunsurile la final.
import { CHOICE, MAX_ANSWER, MAX_WORDS, countFilled, wavesOf } from "../../public/shared/rules.js";
import { active, byId, online } from "../seats.js";
import { WORDS, infoOf, libraryOf } from "../words.js";
import { closeAnswers, collect, roundGame } from "./rounds.js";

const random = (list) => list[crypto.getRandomValues(new Uint32Array(1))[0] % list.length];

/** Categoriile din care se poate alege, după regulile gazdei; dacă nu mai rămâne niciuna, toate. */
function poolOf(room) {
  const all = libraryOf(room[WORDS]), open = all.filter((c) => c.active && !room.settings.without?.includes(c.domain));
  return open.length ? open : all;
}
const unseen = (room) => poolOf(room).filter((c) => !room.shown.includes(c.id));
/** Se mai pot cere altele: sunt destule nearătate în runda asta și votul nu s-a reluat deja de prea multe ori. */
const canReroll = (room) => room.rerolls < CHOICE.rerolls && unseen(room).length >= CHOICE.options;

/** Trei categorii, întâi dintre cele nejucate și din domenii diferite. */
function propose(room, now) {
  const picked = [], pool = poolOf(room), fresh = unseen(room);
  for (const list of [fresh.filter((c) => !room.usedCategories.includes(c.id)), fresh, pool]) {
    while (picked.length < CHOICE.options) {
      const left = list.filter((c) => !picked.includes(c)), apart = left.filter((c) => !picked.some((p) => p.domain === c.domain)), from = apart.length ? apart : left;
      if (!from.length) break;
      const domain = random([...new Set(from.map((c) => c.domain))]); // întâi domeniul: altfel cele cu multe categorii ar ieși mereu
      picked.push(random(from.filter((c) => c.domain === domain)));
    }
  }
  Object.assign(room, { phase: "choosing", options: picked.map((c) => c.id), picks: {}, choice: null, categories: [], deadline: now + CHOICE.lead + CHOICE.ms });
  room.shown.push(...room.options);
}

/** Închide votul dacă au ales toți cei conectați, dacă majoritatea vrea altele sau dacă a trecut timpul. */
function tally(room, now) {
  const voters = online(room).map((p) => p.id), voted = voters.filter((id) => id in room.picks);
  if (canReroll(room) && voted.filter((id) => room.picks[id] === "altele").length > voters.length / 2) {
    room.rerolls++;
    return propose(room, now);
  }
  if (now < room.deadline && (!voters.length || voted.length < voters.length)) return;
  const counts = room.options.map((_, i) => Object.values(room.picks).filter((v) => v === i).length), best = Math.max(...counts);
  const winner = random(room.options.filter((_, i) => counts[i] === best)); // la zero voturi, toate sunt la egalitate
  room.choice = { counts, winner, tie: counts.filter((n) => n === best).length > 1 };
  room.categories = [winner];
  room.usedCategories.push(winner);
  // Cine a intrat în timpul votului joacă și el runda.
  for (const p of active(room)) { room.answers[p.id] ??= []; room.times[p.id] ??= { at: [] }; }
  room.phase = "playing";
  room.startedAt = now + CHOICE.show + CHOICE.ready;
  room.deadline = room.startedAt + room.settings.seconds * 1000;
}

export const maraton = roundGame("maraton", {
  fields: () => ({ options: [], picks: {}, choice: null, shown: [], rerolls: 0 }),
  empty: () => [],
  times: () => ({ at: [] }),
  contests: 3,

  deal(room, now) {
    room.usedCategories ??= []; // rămâne și la revanșă: aceeași cameră nu repetă categoriile
    Object.assign(room, { shown: [], rerolls: 0 });
    propose(room, now);
  },

  expire: (room, now) => (room.phase === "choosing" ? tally(room, now) : collect(room, now)),
  check: (room, now) => { if (room.phase === "choosing") tally(room, now); },
  leave: (room, id) => { delete room.picks?.[id]; },

  /** Votul secret: `i` = a câta opțiune sau „altele”; `n` = a câta propunere, ca un vot întârziat să nu cadă pe alte categorii. */
  pick(room, id, { i, n }, now) {
    if (room.phase !== "choosing" || n !== room.rerolls || !byId(room, id)) return;
    if (!(i === "altele" ? canReroll(room) : Number.isInteger(i) && i >= 0 && i < room.options.length)) return;
    room.picks[id] = i;
    tally(room, now);
  },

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

  /** Cât se votează, ceilalți află doar cine a ales, nu și ce. */
  view: (room) => ({
    cats: Object.fromEntries([...new Set([...(room.options ?? []), ...room.categories])].map((id) => infoOf(room[WORDS], id)).filter(Boolean).map(({ active: _, ...c }) => [c.id, c])),
    options: room.options, choice: room.choice, rerolls: room.rerolls, more: room.phase === "choosing" && canReroll(room), chosen: Object.keys(room.picks ?? {}),
  }),
  mine: (room, id) => ({ pick: room.picks?.[id] ?? null }),
});
