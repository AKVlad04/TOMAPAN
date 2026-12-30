// Construiește data/ghiceste.json din data/ghiceste/*.txt. Cu `--surse`, verifică și articolele Wikipedia trecute la fiecare provocare:
// că există și că cifrele și numele proprii din indicii apar în ele. Ce nu se găsește se tipărește, de verificat de mână.
// Formatul: „## Categorie”, apoi „Răspuns = alias; alias | dificultate 1–3 | articolul” și cinci indicii, câte unul pe rând. „en:” = Wikipedia în engleză.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { normalize } from "../src/text.js";

const DIR = new URL("../data/ghiceste/", import.meta.url), CACHE = new URL("../.cache/ghiceste/", import.meta.url);
const list = readdirSync(DIR).sort().flatMap((file) => readFileSync(new URL(file, DIR), "utf8").split(/^## /m).slice(1).flatMap((part) => {
  const [cat, ...rest] = part.split("\n");
  return rest.join("\n").trim().split(/\n\s*\n/).map((block) => {
    const [head, ...clues] = block.split("\n"), [names, level, src] = head.split("|").map((s) => s.trim()), [name, also] = names.split(/\s*=\s*/);
    return { name, also: (also ?? "").split(";").map((s) => s.trim()).filter(Boolean), field: file.replace(".txt", ""), cat: cat.trim(), level: Number(level), src, clues };
  });
}));
writeFileSync(new URL("../data/ghiceste.json", import.meta.url), `[\n${list.map((r) => JSON.stringify(r)).join(",\n")}\n]\n`);
console.log(`${list.length} de provocări`);

if (process.argv.includes("--surse")) {
  mkdirSync(CACHE, { recursive: true });
  /** titlu → { missing, many, text, pair: titlul din cealaltă limbă }; câte 20 de articole la o cerere, ținute în .cache. */
  const read = async (lang, all) => {
    const found = {};
    for (let i = 0; i < all.length; i += 20) {
      const titles = all.slice(i, i + 20), file = new URL(`${lang}-${createHash("sha1").update(titles.join("|")).digest("hex").slice(0, 12)}.json`, CACHE);
      let part = null;
      try { part = JSON.parse(readFileSync(file, "utf8")); } catch { /* încă necitit */ }
      for (let k = 0; !part; k++) {
        const res = await fetch(`https://${lang}.wikipedia.org/w/api.php?${new URLSearchParams({ action: "query", format: "json", formatversion: 2, redirects: 1, prop: "revisions|langlinks|pageprops", rvprop: "content", rvslots: "main", lllang: lang === "ro" ? "en" : "ro", lllimit: "max", ppprop: "disambiguation", titles: titles.join("|") })}`, { headers: { "User-Agent": "quiz-source-check/1.0" } });
        const { query } = res.ok ? await res.json() : {};
        if (query) {
          const to = Object.fromEntries([...(query.normalized ?? []), ...(query.redirects ?? [])].map((x) => [x.from, x.to])), end = (t) => (to[t] ? end(to[t]) : t);
          part = Object.fromEntries(titles.map((t) => { const p = query.pages.find((x) => x.title === end(t)); return [t, { missing: !p || Boolean(p.missing), many: Boolean(p?.pageprops), text: p?.revisions?.[0].slots.main.content ?? "", pair: p?.langlinks?.[0]?.title }]; }));
          writeFileSync(file, JSON.stringify(part));
        } else if (k > 5) throw new Error(`${lang}: ${res.status}`);
        else await new Promise((r) => setTimeout(r, 5000 * (k + 1)));
      }
      Object.assign(found, part);
    }
    return found;
  };
  const split = (r) => (r.src.startsWith("en:") ? ["en", r.src.slice(3)] : ["ro", r.src]), titlesIn = (lang) => [...new Set(list.map(split).filter(([l]) => l === lang).map(([, t]) => t))];
  const main = { ro: await read("ro", titlesIn("ro")), en: await read("en", titlesIn("en")) }, pairsOf = (lang) => [...new Set(Object.values(main[lang]).map((p) => p.pair).filter(Boolean))];
  const pairs = { en: await read("en", pairsOf("ro")), ro: await read("ro", pairsOf("en")) };
  /** Articolul și perechea lui din cealaltă limbă. */
  const article = (r) => { const [lang, title] = split(r), page = main[lang][title]; return { ...page, text: `${page.text}\n${pairs[lang === "ro" ? "en" : "ro"][page.pair]?.text ?? ""}` }; };
  for (const r of list) {
    const { missing, many, text } = article(r), all = ` ${normalize(text)} `, digits = text.replace(/(?<=\d)[.,\s](?=\d{3})/g, "");
    if (missing || many) console.log(`${r.name}: ${missing ? "lipsește articolul" : "dezambiguizare"} ${r.src}`);
    for (const clue of r.clues) {
      const words = [...clue.replace(/[„”]/g, "").matchAll(/(?<=[^.!?:] )\p{Lu}[\p{L}\d'-]+/gu)].map((m) => m[0]).filter((w) => !all.includes(normalize(w).slice(0, Math.max(4, normalize(w).length - 2))));
      const numbers = [...clue.replace(/(?<=\d)\.(?=\d{3})/g, "").matchAll(/\d+/g)].map((m) => m[0]).filter((n) => !digits.includes(n));
      if (words.length || numbers.length) console.log(`${r.name} · ${clue} · ${[...numbers, ...words].join(", ")}`);
    }
  }
}
