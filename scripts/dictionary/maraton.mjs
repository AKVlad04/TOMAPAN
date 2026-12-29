// Construiește categoriile Maratonului: data/maraton.txt + Wikidata + pluralele din Wiktionary.
//   data/maraton.json            – răspunsurile, pe surse: { categorie: { scris: "Nume|cheie|alias\n…", wikidata: "…" } }
//   public/shared/categories.js  – catalogul comun serverului și telefonului
// Dicționarul M2 (dictionary.json) nu se atinge; cele șapte categorii originale îl folosesc direct.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { stripPrefix, toKey } from "../../src/text.js";

const ROOT = new URL("../../", import.meta.url), CACHE = new URL(".cache/maraton/", ROOT);
const at = (f) => new URL(f, ROOT), read = (f) => readFileSync(at(f), "utf8");

// ---------- ce aducem din Wikidata ----------

const isA = (...q) => `VALUES ?class { ${q.map((x) => `wd:${x}`).join(" ")} } ?i wdt:P31/wdt:P279* ?class .`;
const kindOf = (...q) => `VALUES ?class { ${q.map((x) => `wd:${x}`).join(" ")} } ?i (wdt:P31|wdt:P279)/wdt:P279* ?class .`;
const job = (q) => `?i wdt:P106 wd:${q} .`, RO = "?i wdt:P27 wd:Q218 .", inRo = "?i wdt:P17 wd:Q218 .", madeRo = "?i wdt:P495 wd:Q218 .";

/** categorie → [condiție, câte Wikipedii are cel puțin, „ro” dacă denumirea trebuie să existe în română], una sau mai multe. */
const SOURCES = {
  "orase-ro": [[`${isA("Q640364", "Q16858213")} ${inRo}`, 0]],
  "orase-europa": [["?i wdt:P31/wdt:P279* wd:Q515 . ?i wdt:P17 ?c . ?c wdt:P30 wd:Q46 . ?i wdt:P1082 ?pop . FILTER(?pop >= 100000)", 25]],
  capitale: [["?c wdt:P31 wd:Q3624078 . ?c wdt:P36 ?i .", 20]],
  insule: [["?i wdt:P31 wd:Q23442 .", 25]],
  rauri: [["?i wdt:P31 wd:Q4022 .", 25], [`?i wdt:P31 wd:Q4022 . ${inRo}`, 3]],
  limbi: [["?i wdt:P31 wd:Q1288568 .", 40, "ro"]],
  monede: [["?i wdt:P31/wdt:P279* wd:Q8142 .", 20, "ro"]],
  fotbalisti: [[job("Q937857"), 30]],
  "fotbalisti-romani": [[job("Q937857") + RO, 5]],
  "echipe-fotbal": [["?i wdt:P31 wd:Q476028 .", 18]],
  "echipe-romania": [[`?i wdt:P31 wd:Q476028 . ${inRo}`, 2]],
  sporturi: [["?i wdt:P31 wd:Q31629 .", 25, "ro"]],
  tenis: [[job("Q10833314"), 20]],
  "sportivi-romani": [[`${RO} ?i wdt:P106/wdt:P279* wd:Q2066131 .`, 10]],
  antrenori: [[job("Q628099"), 38]],
  formula1: [[job("Q10841764"), 10]],
  filme: [["?i wdt:P31 wd:Q11424 .", 30], [`?i wdt:P31 wd:Q11424 . ${madeRo}`, 4]],
  seriale: [["?i wdt:P31 wd:Q5398426 .", 14], ["?i wdt:P31 wd:Q5398426 . ?i wdt:P364 wd:Q7913 .", 1]],
  actori: [[job("Q33999"), 42]],
  "actori-romani": [[job("Q33999") + RO, 2]],
  animatie: [["?i wdt:P31/wdt:P279* wd:Q202866 .", 14]],
  desene: [["?i wdt:P31/wdt:P279* wd:Q15711870 .", 8]],
  supereroi: [["?i wdt:P31/wdt:P279* wd:Q1114461 .", 9]],
  emisiuni: [["?i wdt:P31/wdt:P279* wd:Q15416 . ?i wdt:P364 wd:Q7913 .", 1]],
  "cantareti-romani": [[job("Q177220") + RO, 2]],
  cantareti: [[job("Q177220"), 38]],
  trupe: [["?i wdt:P31/wdt:P279* wd:Q215380 .", 22]],
  "trupe-romanesti": [[`?i wdt:P31/wdt:P279* wd:Q215380 . ${madeRo}`, 1]],
  rapperi: [[job("Q2252262"), 16]],
  "genuri-muzicale": [["?i wdt:P31 wd:Q188451 .", 25]],
  alcool: [[kindOf("Q154"), 14, "ro"]],
  "mancaruri-lume": [["?i wdt:P31 wd:Q746549 .", 12]],
  branzeturi: [[kindOf("Q10943"), 8]],
  "rase-caini": [["?i wdt:P31 wd:Q39367 .", 6]],
  marine: [["VALUES ?class { wd:Q160 wd:Q25371 } ?i wdt:P171* ?class . ?i wdt:P225 ?latin .", 12, "ro"]],
  pasari: [["?i wdt:P171* wd:Q5113 . ?i wdt:P225 ?latin .", 12, "ro"]],
  insecte: [["?i wdt:P171* wd:Q1390 . ?i wdt:P225 ?latin .", 12, "ro"]],
  "marci-auto": [["?i wdt:P31 wd:Q786820 .", 12]],
  "modele-auto": [["?i wdt:P31 wd:Q3231690 .", 12]],
  "haine-branduri": [[isA("Q1618899", "Q3661311"), 8]],
  tehnologie: [["?i wdt:P31/wdt:P279* wd:Q18388277 .", 22]],
  aplicatii: [[isA("Q620615", "Q3220391"), 18]],
  "jocuri-video": [["?i wdt:P31 wd:Q7889 .", 13]],
  "personaje-jocuri": [["?i wdt:P31/wdt:P279* wd:Q1569167 .", 7]],
  pokemon: [["?i wdt:P31/wdt:P279* wd:Q3966183 .", 3]],
  "jocuri-mobil": [["?i wdt:P31 wd:Q7889 . ?i wdt:P400 wd:Q94 .", 16]],
  "jocuri-societate": [[isA("Q131436", "Q142714"), 8]],
  youtuberi: [[job("Q17125263"), 14], [job("Q17125263") + RO, 1]],
  meserii: [["?i wdt:P31 wd:Q28640 .", 18, "ro"]],
};
const PEOPLE = ["fotbalisti", "fotbalisti-romani", "tenis", "sportivi-romani", "antrenori", "formula1", "actori", "actori-romani", "cantareti", "cantareti-romani", "rapperi", "youtuberi"];
/** De unde se iau în plus aliasurile din dicționarul M2, la aceeași denumire. */
const LIKE = { "tari-europa": "tari", "tari-asia": "tari", "tari-africa": "tari", "tari-america": "tari", capitale: "orase", "orase-ro": "orase", "orase-europa": "orase", statiuni: "orase", rauri: "ape",
  fructe: "plante", legume: "plante", flori: "plante", copaci: "plante", condimente: "plante", marine: "animale", pasari: "animale", insecte: "animale", ferma: "animale", savana: "animale", padure: "animale", "rase-caini": "animale" };
/** Substantive obișnuite: primesc singularul și pluralul. */
const NOUNS = /^(fructe|legume|deserturi|bauturi|alcool|mancaruri-\w+|condimente|pizza|marine|pasari|insecte|flori|copaci|ferma|savana|padure|vreme|instrumente|obiecte-sport|exercitii|meserii|bucatarie|frigider|ghiozdan|haine|baie|scule|buzunar|vacanta|rotunde|zboara|miros|minecraft|dulciuri|rase-caini)$/;
/** Etichete Wikidata care nu sunt răspunsuri: clase, liste, generalități. */
const JUNK = /^(list|lista|listă|category|categorie|q\d+$)|\b(din românia|sezonul|season|franchise|franciză)\b/i;

// ---------- aducerea datelor ----------

const PREFIXES = `PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> PREFIX skos: <http://www.w3.org/2004/02/skos/core#> PREFIX wikibase: <http://wikiba.se/ontology#> `;
const wait = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
async function sparql(name, query) {
  const file = new URL(`${name}.tsv`, CACHE);
  if (!existsSync(file)) {
    for (;;) {
      const res = await fetch("https://qlever.dev/api/wikidata", { method: "POST", body: PREFIXES + query, headers: { "User-Agent": "tomapan-dictionary-build/1.0", Accept: "text/tab-separated-values", "Content-Type": "application/sparql-query" } });
      const text = await res.text();
      if (res.status === 429) { await wait(Number(text.match(/retry in (\d+)s/)?.[1] ?? res.headers.get("Retry-After") ?? 20) + 2); continue; }
      if (!res.ok || text.includes("An error has occurred")) throw new Error(`${name}: ${res.status} ${text.slice(0, 300)}`);
      writeFileSync(file, text);
      console.log("Wikidata:", name, text.split("\n").length - 2);
      break;
    }
  }
  return readFileSync(file, "utf8").split("\n").slice(1).filter(Boolean).map((l) => l.split("\t").map((v) => v.replace(/^"((?:[^"\\]|\\.)*)"(@[\w-]+|\^\^.*)?$/, "$1").replace(/\\"/g, '"')));
}
const clean = (s) => (s ?? "").replace(/\s*\([^)]*\)/g, "").replace(/( cheese)?( PDO)$| cheese$/, "").replace(/\s+/g, " ").trim();

/** [{ names: [denumirea, celelalte], score }], după notorietate. */
async function wikidata(cat) {
  const found = new Map();
  for (const [n, [where, links, roOnly]] of (SOURCES[cat] ?? []).entries()) {
    const latin = where.includes("?latin"), few = links ? `FILTER(?links >= ${links})` : "";
    const items = await sparql(`${cat}.${n}`, `SELECT ?i (MAX(?links) AS ?s) (SAMPLE(?l1) AS ?ro) (SAMPLE(?l2) AS ?en) (SAMPLE(?l3) AS ?mul)${latin ? " (SAMPLE(?latin) AS ?la)" : ""} WHERE { ${where} ?i wikibase:sitelinks ?links . ${few}
      OPTIONAL { ?i rdfs:label ?l1 . FILTER(LANG(?l1) = "ro") } OPTIONAL { ?i rdfs:label ?l2 . FILTER(LANG(?l2) = "en") } OPTIONAL { ?i rdfs:label ?l3 . FILTER(LANG(?l3) = "mul") } } GROUP BY ?i`);
    // La oameni, celelalte nume din Wikidata sunt mai ales formele oficiale, pe care nu le scrie nimeni.
    const alts = PEOPLE.includes(cat) ? [] : await sparql(`${cat}.${n}.alt`, `SELECT DISTINCT ?i ?a WHERE { ${where} ?i wikibase:sitelinks ?links . ${few} ?i skos:altLabel ?a . FILTER(LANG(?a) = "ro"${roOnly ? "" : ' || LANG(?a) = "en"'}) }`);
    const more = Map.groupBy(alts, ([i]) => i);
    for (const [i, s, ro, en, mul, la] of items) {
      const names = [ro, ...(roOnly ? [] : [en, mul])].map(clean).filter(Boolean);
      if (!names.length || JUNK.test(names[0]) || (latin && toKey(names[0]) === toKey(la)) || names[0].length > 60) continue;
      names[0] = names[0].replace(/^limba /i, "").replace(/^\p{Ll}(?=[\p{Ll} -]+$)/u, (c) => c.toUpperCase());
      // Titlurile vechi și formele lungi încarcă dicționarul degeaba.
      found.set(i, { names: [...names, ...(more.get(i) ?? []).map(([, a]) => clean(a)).filter((a) => a.length > 2 && a.length <= 32).slice(0, 8)], score: Number(s) || 1 });
    }
  }
  return [...found.values()].sort((a, b) => b.score - a.score);
}

// ---------- singular și plural ----------

const forms = new Map(), pair = (a, b) => { for (const [x, y] of [[a, b], [b, a]]) forms.set(x, (forms.get(x) ?? new Set()).add(y)); };
for (const line of read(".cache/dictionary/wiktionary.jsonl").split("\n")) {
  if (!line) continue;
  const { w, pos, forms: list } = JSON.parse(line);
  if (pos !== "noun" || !/^[\p{Ll}-]{3,}$/u.test(w)) continue;
  for (const [f, tags] of list) if ((tags === "plural" || tags === "accusative indefinite nominative plural") && /^[\p{Ll}-]{3,}$/u.test(f) && f !== w) pair(toKey(w), toKey(f));
}
/** „Suc de mere” → „sucuri de mere”; la două cuvinte de alt fel nu ghicim acordul. */
function inflected(name) {
  const [first, ...rest] = name.toLowerCase().split(" ");
  return rest.length && !/^(de|cu|din|pentru|la|în|pe)$/.test(rest[0]) ? [] : [...(forms.get(toKey(first)) ?? [])].map((f) => [f, ...rest].join(" "));
}

// ---------- construirea ----------

const m2 = new Map();
for (const line of read("data/dictionary.tsv").split("\n").slice(1)) {
  const [cat, name, aliases] = line.split("\t");
  if (name) m2.set(`${cat}:${toKey(stripPrefix(cat, name.toLowerCase()))}`, (aliases ?? "").split("|").filter(Boolean));
}
const catalog = [], data = {}, report = [];
mkdirSync(CACHE, { recursive: true });

async function build([id, label, one, domain, kind, art], written) {
  catalog.push({ id, label, one, domain, kind, art });
  if (domain === "original") return;
  const keys = new Map(), entities = []; // cheie → entitatea ei
  const own = (names) => names.flatMap((n) => [toKey(n), toKey(stripPrefix(id, n.toLowerCase()))]).filter((k) => k.length > 1 && k.length <= 60);
  const add = (names, score, source) => {
    const [first, ...rest] = own(names);
    if (!first) return;
    const known = keys.get(first) ?? (source === "wikidata" && names[1] ? keys.get(toKey(names[1])) : null);
    const e = known ?? { name: names[0].replaceAll("|", " "), written: new Set(), keys: [], source, score };
    if (known) known.score = Math.max(known.score, score); else entities.push(e);
    if (source === "scris") for (const n of names) e.written.add(n);
    for (const k of new Set([first, ...rest])) if (!keys.has(k)) { keys.set(k, e); e.keys.push(k); }
  };
  const list = written.split(",").map((x) => x.trim().split("=").map((s) => s.trim()).filter(Boolean)).filter((x) => x.length);
  // Întâi toate denumirile, apoi aliasurile: „Popescu” ca alias nu ia locul unei denumiri scrise mai jos.
  for (const names of list) add([names[0]], 1, "scris");
  for (const names of list) add(names, 1, "scris");
  for (const { names, score } of await wikidata(id)) add(names, score, "wikidata");

  const extra = (e, k) => { if (k.length > 1 && !keys.has(k)) { keys.set(k, e); e.keys.push(k); } };
  for (const e of entities) {
    for (const k of m2.get(`${LIKE[id]}:${toKey(stripPrefix(LIKE[id], e.name.toLowerCase()))}`) ?? []) extra(e, k);
    if (NOUNS.test(id)) for (const w of e.written) for (const f of inflected(w)) extra(e, toKey(f));
    const short = e.name.replace(/^(the|a|an|fc|afc|ac|as|cs|csm|fk|sc|ssc|acs) (?=.{3})/i, "").replace(/ (fc|cf|afc|f\.c\.)$/i, "");
    if (short !== e.name) extra(e, toKey(short));
  }
  if (id === "modele-auto") for (const e of entities) { const [, ...model] = e.name.split(" "); if (model.length) extra(e, toKey(model.join(" "))); }
  if (PEOPLE.includes(id)) {
    // Numele de familie singur e acceptat doar când trimite clar la cineva: unicul din listă sau mult mai cunoscut decât următorul.
    const byLast = new Map();
    for (const e of entities) {
      const words = e.name.split(" "), last = words.at(-1);
      if (words.length < 2 || toKey(last).length < 3 || /^(jr\.?|junior|sr\.?|i+)$/i.test(last)) continue;
      const from = words.findIndex((w, i) => i > 0 && /^(van|von|de|di|da|del|della|der|le|la|el|al|dos|ter|ten)$/i.test(w));
      for (const k of new Set([toKey(last), from > 0 ? toKey(words.slice(from).join(" ")) : toKey(last)])) byLast.set(k, [...(byLast.get(k) ?? []), e]);
    }
    for (const [k, es] of byLast) { const [a, b] = es.sort((x, y) => y.score - x.score); if (!b || a.score >= b.score * 1.4) extra(a, k); }
  }
  // Prima cheie e id-ul entității, deci nu se schimbă la o reconstruire.
  data[id] = {};
  for (const source of ["scris", "wikidata"]) data[id][source] = entities.filter((e) => e.source === source && e.keys.length).map((e) => [e.name, ...e.keys].join("|")).join("\n");
  report.push([id, entities.length]);
}

const blocks = read("data/maraton.txt").split(/^## /m).slice(1);
for (const b of blocks) {
  const [head, ...rest] = b.split("\n");
  await build(head.split(";").map((s) => s.trim()), rest.join(" "));
}
writeFileSync(at("data/maraton.json"), JSON.stringify(data, null, 1) + "\n");

const DOMAINS = { original: "TOMAPAN", geografie: "Geografie", sport: "Sport", filme: "Filme și seriale", muzica: "Muzică", mancare: "Mâncare și băuturi", natura: "Natură și animale", branduri: "Mașini și branduri", gaming: "Gaming", obiecte: "Viața de zi cu zi", amuzante: "Amuzante" };
writeFileSync(at("public/shared/categories.js"), `// Categoriile Maratonului. Fișier generat de scripts/dictionary/maraton.mjs din data/maraton.txt.
// kind: „inchisa” = listă completă, „extinsa” = se poate completa prin vot, „deschisa” = ce nu e în listă trece, dacă nu contestă nimeni.
export const DOMAINS = {\n${Object.entries(DOMAINS).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join("\n")}\n};
export const LIBRARY = [\n${catalog.map((c) => `  { ${Object.entries(c).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(", ")} },`).join("\n")}\n];\n`);
console.log(report.map(([a, b]) => `${a} ${b}`).join("\n"));
