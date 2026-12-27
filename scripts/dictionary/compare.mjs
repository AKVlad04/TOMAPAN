// Rata de acceptare pe lista de răspunsuri uzuale din auditul M0: dicționarul vechi (git) față de cel nou.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { check } from "../../src/validation.js";
import { normalize, stripPrefix } from "../../src/text.js";

const { uzuale, suspecte } = JSON.parse(readFileSync(new URL("../../test/m0-answers.json", import.meta.url)));
const old = JSON.parse(execFileSync("git", ["show", "b85c3c6:data/answers.seed.json"], { maxBuffer: 1e8 }));
const plain = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const oldSets = Object.fromEntries(Object.entries(old).map(([c, l]) => [c, new Set(l.map(plain))]));
const cat = (c) => (c === "tariAlt" ? "tari" : c);
const now = (c, v) => check(c, stripPrefix(c, normalize(v))[0].toUpperCase(), v);
const ok = (r) => r.status === "valid" || r.status === "corrected";

for (const [title, lists] of [["RĂSPUNSURI UZUALE", uzuale], ["INTRĂRI SUSPECTE", suspecte]]) {
  console.log(title);
  const sum = [0, 0, 0];
  for (const [c, list] of Object.entries(lists)) {
    const before = list.filter((v) => oldSets[cat(c)].has(plain(v)));
    const after = list.filter((v) => ok(now(cat(c), v)));
    const corrected = list.filter((v) => now(cat(c), v).status === "corrected");
    [before.length, after.length, list.length].forEach((n, i) => { if (c !== "tariAlt") sum[i] += n; });
    const show = title.startsWith("R") ? list.filter((v) => !after.includes(v)) : after;
    console.log(` ${c}: ${before.length} → ${after.length} din ${list.length}${corrected.length ? ` (corectate: ${corrected.join(", ")})` : ""} | ${title.startsWith("R") ? "respinse" : "acceptate"}: ${show.join(", ") || "—"}`);
  }
  console.log(` TOTAL fără tariAlt: ${sum[0]} → ${sum[1]} din ${sum[2]}`);
}
