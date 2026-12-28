// Unic: runda din Clasic, dar punctează doar răspunsurile pe care nu le-a mai scris nimeni (scoring.js).
import { CATEGORIES } from "../../public/shared/rules.js";
import { pickLetter } from "../scoring.js";
import { STOP_ROUND } from "./classic.js";
import { roundGame } from "./rounds.js";

export const unic = roundGame("unic", {
  ...STOP_ROUND,
  fields: () => ({ usedCategories: [] }),
  deal(room, now) {
    if (room.settings.format === "una") room.categories = [pickLetter(CATEGORIES.map((c) => c.id), room.usedCategories)];
    STOP_ROUND.deal(room, now);
  },
});
