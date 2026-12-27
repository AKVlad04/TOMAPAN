// Descarcă sursele brute în .cache/dictionary (nu intră în git). Fișierele existente nu se descarcă din nou.
import {
  closeSync, createReadStream, createWriteStream, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, renameSync, writeFileSync,
} from "node:fs";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { inflateRawSync } from "node:zlib";

export const CACHE = new URL("../../.cache/dictionary/", import.meta.url);
const HEADERS = { "User-Agent": "tomapan-dictionary-build/1.0" };
const QLEVER = "https://qlever.dev/api/wikidata"; // copie publică a Wikidata, fără limita de 60 s a serviciului oficial

const PREFIXES = `PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX schema: <http://schema.org/> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#> PREFIX wikibase: <http://wikiba.se/ontology#> `;

const isA = (...q) => `VALUES ?class { ${q.map((x) => `wd:${x}`).join(" ")} } ?i wdt:P31/wdt:P279* ?class .`;

// Ce înseamnă fiecare categorie în Wikidata.
const SELECTORS = {
  // stat suveran, stat cu recunoaștere limitată, țară constitutivă a Regatului Unit
  tari: isA("Q3624078", "Q10711424", "Q3336843"),
  // așezare urbană / oraș / municipiu cu populație; satele se exclud la construire
  orase: `?i wdt:P1566 ?geo . ?i wdt:P1082 ?pop . FILTER(?pop >= 15000)`,
  orase_ro: isA("Q16858213", "Q640364"),
  // munte, lanț muntos, masiv, vârf, vulcan
  munti: isA("Q8502", "Q46831", "Q1061151", "Q207326", "Q8072"),
  // râu, lac, mare, ocean, cascadă, golf, strâmtoare, canal
  ape: isA("Q4022", "Q23397", "Q165", "Q9430", "Q34038", "Q39594", "Q1322134", "Q37901", "Q12284"),
  plante: `?i wdt:P171* wd:Q756 . ?i wdt:P225 ?latin .`,
  animale: `?i wdt:P171* wd:Q729 . ?i wikibase:sitelinks ?n . FILTER(?n >= 4) ?i wdt:P225 ?latin .`,
  rase: isA("Q39367", "Q43577", "Q1160573"),
  // fructe, legume, flori, copaci, cereale, plante aromatice, plante de cultură: produse, nu specii
  culturi: `VALUES ?class { wd:Q3314483 wd:Q11004 wd:Q506 wd:Q10884 wd:Q12117 wd:Q207123 wd:Q235352 } ?i (wdt:P31|wdt:P279)/wdt:P279* ?class .`,
  // grupuri de animale fără poziție taxonomică (ex. „maimuță”, „vacă”)
  grupuri: `?i (wdt:P31|wdt:P279)/wdt:P279* ?class . VALUES ?class { wd:Q55983715 wd:Q622852 wd:Q57814795 }`,
  nume: isA("Q202444"),
};

const QUERIES = {};
for (const [name, where] of Object.entries(SELECTORS)) {
  const extra = where.includes("?latin") ? " (SAMPLE(?latin) AS ?la)" : "";
  QUERIES[`${name}.items`] = `SELECT ?i (MAX(?links) AS ?s) (SAMPLE(?l1) AS ?ro) (SAMPLE(?l2) AS ?en) (SAMPLE(?l3) AS ?mul) (SAMPLE(?r) AS ?inRo) (SAMPLE(?t) AS ?wiki)${extra} WHERE {
    ${where} ?i wikibase:sitelinks ?links .
    OPTIONAL { ?i rdfs:label ?l1 . FILTER(LANG(?l1) = "ro") }
    OPTIONAL { ?i rdfs:label ?l2 . FILTER(LANG(?l2) = "en") }
    OPTIONAL { ?i rdfs:label ?l3 . FILTER(LANG(?l3) = "mul") }
    OPTIONAL { ?i wdt:P17 ?r . FILTER(?r = wd:Q218) }
    OPTIONAL { ?t schema:about ?i . ?t schema:isPartOf <https://ro.wikipedia.org/> }
  } GROUP BY ?i`;
  QUERIES[`${name}.alt`] = `SELECT DISTINCT ?i ?a WHERE { ${where} { ?i skos:altLabel ?a . FILTER(LANG(?a) = "ro") } UNION { ?i wdt:P1843 ?a . FILTER(LANG(?a) = "ro") } UNION { ?i wdt:P1705 ?a } }`;
}
QUERIES["orase.geo"] = `SELECT ?i ?geo WHERE { { ${SELECTORS.orase} } UNION { ${SELECTORS.orase_ro} ?i wdt:P1566 ?geo } }`;
// Genurile (nu speciile) pot fi răspunsuri și cu numele latin: „Ficus”. Păsările descind din dinozauri, deci se scad la construire.
QUERIES["genuri"] = `SELECT ?i WHERE { ?i wdt:P105 wd:Q34740 . ?i wikibase:sitelinks ?s . FILTER(?s >= 6) }`;
for (const [name, root] of [["dinozauri", "Q430"], ["pasari", "Q5113"]]) {
  QUERIES[`genuri.${name}`] = `SELECT ?i WHERE { ?i wdt:P171* wd:${root} . ?i wdt:P105 wd:Q34740 . ?i wikibase:sitelinks ?s . FILTER(?s >= 6) }`;
}
// Cât de folosit este un prenume: persoane din Wikidata, separat pentru cele din România și Republica Moldova.
QUERIES["nume.use"] = `SELECT ?i (COUNT(?h) AS ?n) WHERE { ?h wdt:P735 ?i } GROUP BY ?i`;
QUERIES["nume.useRo"] = `SELECT ?i (COUNT(DISTINCT ?h) AS ?n) WHERE { VALUES ?c { wd:Q218 wd:Q217 } ?h wdt:P27 ?c . ?h wdt:P735 ?i } GROUP BY ?i`;
// Numele englezești ale speciilor leagă cuvintele din Wiktionary (glosate în engleză) de categoria lor.
QUERIES["taxoni.eng"] = `SELECT ?i ?a WHERE { ?i wdt:P1843 ?a . FILTER(LANG(?a) = "en") }`;

const file = (name) => new URL(name, CACHE);

async function download(url, target, init) {
  const res = await fetch(url, { headers: HEADERS, ...init });
  if (res.status === 429) {
    // QLever limitează timpul de calcul pe oră și spune cât trebuie așteptat.
    const seconds = Number((await res.text()).match(/retry in (\d+)s/)?.[1] ?? res.headers.get("Retry-After") ?? 60);
    console.log(`  limită atinsă, aștept ${seconds + 5} s`);
    await new Promise((ok) => setTimeout(ok, (seconds + 5) * 1000));
    return download(url, target, init);
  }
  if (!res.ok) throw new Error(`${res.status} ${url.slice(0, 80)} ${(await res.text()).slice(0, 500)}`);
  const tmp = new URL(`${target.href}.part`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  // Dacă expiră în timpul exportului, QLever răspunde tot cu 200 și scrie eroarea la sfârșitul datelor.
  const fd = openSync(tmp);
  const tail = Buffer.alloc(1000);
  readSync(fd, tail, 0, 1000, Math.max(0, fstatSync(fd).size - 1000));
  closeSync(fd);
  if (tail.includes("An error has occurred")) throw new Error(`Rezultat incomplet: ${target.pathname}`);
  renameSync(tmp, target);
}

/** Dezarhivează un zip cu un singur fișier (formatul GeoNames). */
function unzipSingle(buf) {
  return inflateRawSync(buf.subarray(30 + buf.readUInt16LE(26) + buf.readUInt16LE(28)));
}

async function fetchWikidata() {
  for (const [name, query] of Object.entries(QUERIES)) {
    const target = file(`${name}.tsv`);
    if (existsSync(target)) continue;
    console.log("Wikidata:", name);
    await download(QLEVER, target, {
      method: "POST",
      headers: { ...HEADERS, Accept: "text/tab-separated-values", "Content-Type": "application/sparql-query" },
      body: PREFIXES + query,
    });
  }
}

async function fetchGeoNames() {
  if (existsSync(file("cities5000.txt"))) return;
  console.log("GeoNames: cities5000");
  await download("https://download.geonames.org/export/dump/cities5000.zip", file("cities5000.zip"));
  writeFileSync(file("cities5000.txt"), unzipSingle(readFileSync(file("cities5000.zip"))));
}

async function fetchWiktionary() {
  if (existsSync(file("wiktionary.jsonl"))) return;
  console.log("Wiktionary (kaikki.org, 430 MB)");
  const raw = file("wiktionary-raw.jsonl");
  if (!existsSync(raw)) await download("https://kaikki.org/dictionary/Romanian/kaikki.org-dictionary-Romanian.jsonl", raw);
  // Păstrăm doar substantivele și numele, cu ce ne trebuie: sensuri, teme și forme flexionare.
  const out = createWriteStream(file("wiktionary.part"));
  for await (const line of createInterface({ input: createReadStream(raw) })) {
    const e = JSON.parse(line);
    if (e.pos !== "noun" && e.pos !== "name") continue;
    const senses = (e.senses || []).map((s) => ({
      g: s.glosses?.at(-1), tags: s.tags, topics: s.topics, form: (s.form_of || s.alt_of)?.[0]?.word,
      cat: (s.categories || []).map((c) => c.name ?? c),
    }));
    const forms = (e.forms || []).map((f) => [f.form, (f.tags || []).join(" ")]);
    out.write(JSON.stringify({ w: e.word, pos: e.pos, senses, forms, cat: (e.categories || []).map((c) => c.name ?? c) }) + "\n");
  }
  await new Promise((ok) => out.end(ok));
  renameSync(file("wiktionary.part"), file("wiktionary.jsonl"));
}

mkdirSync(CACHE, { recursive: true });
await Promise.all([fetchWikidata(), fetchGeoNames(), fetchWiktionary()]);
console.log("Surse gata în", CACHE.pathname);
