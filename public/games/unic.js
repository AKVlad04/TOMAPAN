// Unic: runda din Clasic, cu alt punctaj; duplicatele își pierd punctele la prezentare (reveal.js).
import { isRight } from "../shared/rules.js";
import { RULE, roundsUI, summaryOf } from "./rounds.js";

export const OPTIONS = {
  format: { name: "Categorii", text: (v) => (v === "una" ? "Una pe rundă" : "Toate șapte"), say: (v) => (v === "una" ? "o categorie pe rundă" : "toate categoriile") },
  rounds: RULE.rounds, seconds: RULE.seconds, grace: RULE.grace, difficulty: RULE.difficulty,
};
export const summary = summaryOf(OPTIONS);
export const create = (kit) => roundsUI(kit, () => ({ why: (c) => (c.points ? "nu l-a mai scris nimeni" : isRight(c) ? "dar l-a mai scris cineva" : "") }));
