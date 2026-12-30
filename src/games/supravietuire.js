// Supraviețuire: toți răspund deodată, timpul scade la fiecare rundă. Categoria o alege serverul, dintre cele la care oricine știe ceva.
import { HEARTS, QUICK, limitOf } from "../../public/shared/knockout.js";
import { baseOf, isOriginal } from "../validation.js";
import { random } from "./ballot.js";
import { blankRow, drop, eligible, fresh, knockout, newRound, record, settle } from "./knockout.js";

const INTRO_MS = 2400, FIRST_MS = 4200; // cât se citește categoria
const LATE_MS = 350; // cât mai poate întârzia pe drum un răspuns trimis la timp
const CALM_MS = 2200, LOSS_MS = 3600, LAST_MS = 5000;

/** Literele apar treptat: din ce rundă și cât de des. */
const LETTER_FROM = [[9, 0.7], [6, 0.5], [4, 0.3]];
const ENOUGH = 7; // atâtea răspunsuri scrise de mână, deci uzuale, trebuie să aibă o literă
/** La categoriile din M2 dicționarul e enorm: literele sunt cele cu destule răspunsuri în lista de răspunsuri uzuale (test/m0-answers.json). */
const COMMON = { tari: "ABCEGILMNPRST", orase: "BST", munti: "BCFGMPR", ape: "ABCDMNOPST", plante: "ABCLMOPRST", animale: "BCGLMPRSV", nume: "ACDEILMRSTV" };
/** Unde o literă ajută: la persoane, filme sau echipe nu e clar care dintre cuvinte contează. */
const LETTERED = ["capitale", "sporturi", "fructe", "legume", "pasari", "flori", "copaci", "marci-auto", "meserii", "haine", "instrumente", "haine-branduri", "tehnologie"];

const found = new Map();
/** Literele cu care se poate cere categoria, sau niciuna. */
export const lettersOf = (cat) => (isOriginal(cat) || LETTERED.includes(cat) ? startsOf(cat) : []);
/** Literele cu care încep destule răspunsuri uzuale: `least` sau mai multe. */
export function startsOf(cat, least = ENOUGH, common = COMMON) {
  if (isOriginal(cat)) return [...(common[cat] ?? "")];
  if (!found.has(cat)) {
    const count = {}, base = baseOf(cat), written = base.find(([source]) => source === "scris")?.[1] || base.map(([, all]) => all).join("\n");
    for (const line of written.split("\n")) { const l = line.split("|")[1]?.[0]?.toUpperCase(); if (l) count[l] = (count[l] ?? 0) + 1; }
    found.set(cat, count);
  }
  const count = found.get(cat);
  return Object.keys(count).filter((l) => count[l] >= least && /[A-Z]/.test(l));
}

function next(room, now) {
  const open = eligible(room), quick = open.filter((c) => QUICK.includes(c.id)), cat = fresh(room, quick.length > 2 ? quick : open);
  const chance = room.tie ? 0 : LETTER_FROM.find(([from]) => room.round + 1 >= from)?.[1] ?? 0, letters = Math.random() < chance ? lettersOf(cat) : [];
  newRound(room, now, cat, room.round ? INTRO_MS : FIRST_MS, letters.length ? random(letters) : null);
}

/** Timpul a expirat sau au răspuns toți. */
function close(room, now) {
  const { alive, done, lives, run } = room, lost = alive.filter((id) => !done[id]), healed = [];
  if (room.tie) return settle(room, now, { kind: "again", lost, out: [] }, CALM_MS);
  for (const id of alive) {
    if (done[id]) {
      if (++run[id] % HEARTS.run === 0 && lives[id] < HEARTS.most && room.round <= HEARTS.heal) { lives[id]++; healed.push(id); room.game.answers.find((a) => a[0] === id && a[1] === room.round)[10] = 1; }
    } else { run[id] = 0; lives[id]--; blankRow(room, id); }
  }
  const dying = alive.filter((id) => !lives[id]);
  room.tie = dying.length === alive.length; // și-au pierdut toți ultima viață deodată: se departajează între ei
  const out = room.tie ? [] : dying;
  drop(room, out);
  settle(room, now, { kind: room.tie ? "tie" : "round", lost, healed, out, said: said(room) }, out.length ? LAST_MS - 600 * (room.alive.length > 1) : lost.length || healed.length ? LOSS_MS : CALM_MS);
}
const said = (room) => Object.fromEntries(Object.entries(room.done).map(([id, { name }]) => [id, name]));

export const supravietuire = knockout("supravietuire", {
  fields: () => ({ lives: {}, run: {}, done: {}, tie: false, limit: 0 }),
  begin(room) {
    room.lives = Object.fromEntries(room.alive.map((id) => [id, HEARTS.most]));
    room.run = Object.fromEntries(room.alive.map((id) => [id, 0]));
    room.tie = false;
  },
  next,
  deal(room) {
    room.done = {};
    if (room.round > HEARTS.calm) for (const id of room.alive) room.lives[id] = Math.min(room.lives[id], 1); // moartea subită: prima greșeală e ultima
    room.limit = limitOf(room.round);
    room.deadline = room.startedAt + room.limit + LATE_MS;
  },

  may: (room, id) => !room.done[id],
  answer(room, id, c, now) {
    record(room, id, c, Math.min(now - room.startedAt, room.limit), { fast: Number(!Object.keys(room.done).length) });
    room.done[id] = { name: c.name };
    if (room.tie) { // la departajare, primul răspuns corect câștigă
      const out = room.alive.filter((x) => x !== id);
      drop(room, out);
      return settle(room, now, { kind: "won", id, lost: out, out, said: said(room) }, LAST_MS);
    }
    if (room.alive.every((x) => room.done[x])) close(room, now);
  },
  expire: close,
  check: (room, now) => { if (now >= room.startedAt && room.alive.every((id) => room.done[id])) close(room, now); },

  view: ({ limit, tie }) => ({ limit, tie }),
  /** Ce a răspuns fiecare se vede abia la final; până atunci, doar că a scăpat. */
  seat: (room, id) => ({ lives: room.lives[id] ?? 0, run: (room.run[id] ?? 0) % HEARTS.run, safe: Boolean(room.done[id]) }),
});
