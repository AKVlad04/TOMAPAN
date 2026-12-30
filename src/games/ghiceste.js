// Ghicește: toți caută același răspuns, din cinci indicii care apar pe rând. O încercare la fiecare indiciu; punctele scad cu fiecare.
import { CLUES } from "../../public/shared/knockout.js";
import { FIELDS, RIDDLES, verdict } from "../riddles.js";
import { online } from "../seats.js";
import { random } from "./ballot.js";
import { byPoints, enroll, knockout, newRound, record, scoreOf, settle } from "./knockout.js";

const CAT = "ghiceste"; // categoria trecută în istoric; cea adevărată e a fiecărei provocări
const READY_MS = 3200, RESULT_MS = 10_000;
const LATE_MS = 350; // un răspuns sosit imediat după un indiciu nou a fost scris la cel dinainte

const riddleOf = (room) => RIDDLES.get(room.riddle);

/** O provocare nejucată în cameră, din alt domeniu decât cea dinainte. */
function pick(room) {
  const used = (room.usedRiddles ??= []), last = RIDDLES.get(used.at(-1))?.field;
  let open = [...RIDDLES.values()].filter((r) => !used.includes(r.id));
  if (!open.length) { used.length = 0; open = [...RIDDLES.values()]; }
  const fields = [...new Set(open.map((r) => r.field))], field = random(fields.length > 1 ? fields.filter((f) => f !== last) : fields), { id } = random(open.filter((r) => r.field === field));
  used.push(id);
  return id;
}

function close(room, now) {
  const { id: key, name } = riddleOf(room), { answers } = room.game;
  for (const id of room.alive) if (!room.guessed[id]) {
    const value = room.said[id] ?? "", i = answers.filter((a) => a[0] === id && a[1] === room.round).length;
    answers.push([id, room.round, CAT, i, value, key, name, value ? "unknown" : "empty", 0, 0, 0, null, 0]);
  }
  room.done++;
  settle(room, now, { kind: "raspuns", out: [] }, RESULT_MS);
}
/** Nu mai are cine răspunde: au ghicit toți cei conectați sau și-au folosit și ultima încercare. */
function closeIfDone(room, now) {
  const here = online(room).filter((p) => room.alive.includes(p.id));
  if (room.step && here.length && here.every(({ id }) => room.guessed[id] || room.tried[id] === CLUES.points.length)) close(room, now);
}

const engine = knockout(CAT, {
  // step: câte indicii se văd; guessed: jucător → la al câtelea a ghicit; tried: jucător → ultimul la care a încercat; said: ultima lui greșeală
  fields: () => ({ done: 0, riddle: null, step: 0, limit: 0, guessed: {}, tried: {}, said: {} }),
  ids: [],
  begin: (room) => { room.done = 0; },
  next(room, now) {
    enroll(room);
    room.round = room.done; // o rundă întreruptă se reia, cu altă provocare
    newRound(room, now, CAT, READY_MS);
  },
  deal(room) { Object.assign(room, { riddle: pick(room), step: 0, limit: CLUES.ms, guessed: {}, tried: {}, said: {}, deadline: room.startedAt }); },
  expire(room, now) {
    if (room.step === CLUES.points.length) return close(room, now);
    Object.assign(room, { step: room.step + 1, startedAt: now, deadline: now + CLUES.ms });
  },
  check: closeIfDone,

  may: (room, id) => room.step > 0 && !room.guessed[id] && (room.tried[id] ?? 0) < room.step,
  judge(room, id, value, now) {
    const riddle = riddleOf(room), late = now - room.startedAt < LATE_MS && (room.tried[id] ?? 0) < room.step - 1, status = verdict(riddle, value);
    room.tried[id] = room.step - Number(late);
    if (status) return { status, id: riddle.id, name: riddle.name };
    room.said[id] = value.toWellFormed();
    closeIfDone(room, now);
    return { status: "unknown", why: "wrong" };
  },
  answer(room, id, c, now) {
    const step = (room.guessed[id] = room.tried[id]);
    record(room, id, c, (room.step - 1) * CLUES.ms + now - room.startedAt, { points: CLUES.points[step - 1], fast: Number(step === 1) });
    closeIfDone(room, now);
  },
  ...byPoints,

  /** Răspunsul și indiciile următoare nu pleacă de pe server înainte de vreme. */
  view(room) {
    const r = riddleOf(room), open = room.phase !== "playing";
    return {
      cats: r ? { [CAT]: { id: CAT, label: r.cat, one: r.cat, domain: r.field, art: FIELDS[r.field].art } } : {},
      clues: r?.clues.slice(0, open ? undefined : room.step) ?? [], step: room.step, limit: room.limit, guessed: room.guessed,
      tried: Object.keys(room.tried).filter((id) => room.tried[id] === room.step), solution: open ? r?.name ?? null : null,
    };
  },
  /** Cine a ghicit își vede răspunsul și după o reconectare. */
  mine: (room, id) => (room.guessed[id] ? { solution: riddleOf(room).name } : {}),
  seat: (room, id) => ({ score: scoreOf(room, id) }),
});
export const ghiceste = { ...engine, pool: undefined }; // nu depinde de categoriile din dicționar
