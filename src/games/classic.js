// Clasic: șapte categorii, o literă și STOP.
import { LETTERS, countFilled, stopRule } from "../../public/shared/rules.js";
import { pickLetter } from "../scoring.js";
import { collect, roundGame, saveAnswers, takeAnswers } from "./rounds.js";

const STARTING_MS = 2100; // literele se rotesc pe ecran
export const REVEAL_MS = 1100; // litera extrasă se vede pe tot ecranul; cronometrul pornește după

/** Runda cu STOP, folosită și de Unic. */
export const STOP_ROUND = {
  deal(room, now) {
    room.phase = "starting";
    room.letter = pickLetter(LETTERS[room.settings.difficulty], room.usedLetters);
    room.deadline = now + STARTING_MS;
  },

  expire(room, now) {
    if (room.phase !== "starting") return collect(room, now);
    room.phase = "playing";
    room.startedAt = now + REVEAL_MS;
    room.deadline = room.settings.seconds ? room.startedAt + room.settings.seconds * 1000 : null;
  },

  play(room, id, msg, now, ticked) {
    if (msg.t === "answers") return takeAnswers(room, id, msg, now, ticked);
    if (!["playing", "grace", "collecting"].includes(room.phase) || !room.answers[id]) return;
    saveAnswers(room, id, msg, now);
    if (room.phase !== "playing") return; // altcineva a fost mai rapid
    const { need } = stopRule(now - room.startedAt, room.settings.seconds, room.categories.length);
    if (countFilled(room.answers[id]) < need) return { error: `Pentru STOP ai nevoie de ${need === 1 ? "un răspuns" : `${need} răspunsuri`}.` };
    room.locked.push(id);
    room.final.push(id);
    room.stoppedBy = id;
    if (!room.settings.grace) return collect(room, now);
    room.phase = "grace";
    room.deadline = Math.min(now + room.settings.grace * 1000, room.deadline ?? Infinity);
  },
};

export const classic = roundGame("classic", STOP_ROUND);
