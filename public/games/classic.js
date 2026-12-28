// Clasic: exact ecranele comune.
import { RULE, roundsUI, summaryOf } from "./rounds.js";

export const OPTIONS = { rounds: RULE.rounds, seconds: RULE.seconds, grace: RULE.grace, difficulty: RULE.difficulty };
export const summary = summaryOf(OPTIONS);
export const create = (kit) => roundsUI(kit);
