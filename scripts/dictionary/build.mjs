// Construiește dicționarul din sursele aduse de fetch.mjs și din data/dictionary-manual.json.
//   data/dictionary.tsv   – toate entitățile, cu aliasuri și sursă (pentru verificare, nu ajunge în Worker)
//   data/dictionary.json  – ce folosește serverul: aceleași entități pe litere, fără surse
import { execFileSync } from "node:child_process";
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { CATEGORIES, MAX_ANSWER } from "../../public/shared/rules.js";
import { normalize, stripPrefix, toKey } from "../../src/text.js";

const ROOT = new URL("../../", import.meta.url);
const CACHE = new URL(".cache/dictionary/", ROOT);

// ---------- citire ----------

const text = (cell) => (cell?.startsWith('"') ? cell.replace(/"(@[\w-]+)?$/, "").slice(1).replaceAll('\\"', '"') : "");
const commas = (s) => s.replace(/[ţşŢŞ]/g, (c) => ({ ţ: "ț", ş: "ș", Ţ: "Ț", Ş: "Ș" })[c]);
const qid = (cell) => cell.match(/Q\d+/)?.[0];

async function* rows(name) {
  let first = true;
  for await (const line of createInterface({ input: createReadStream(new URL(`${name}.tsv`, CACHE)) })) {
    if (first) first = false;
    else yield line.split("\t");
  }
}

/** Entitățile Wikidata care trec de `keep`, cu numele lor alternative. */
async function wikidata(name, keep) {
  const items = new Map();
  for await (const [i, links, ro, en, mul, inRo, wiki, latin] of rows(`${name}.items`)) {
    const title = wiki ? decodeURIComponent(wiki.replace(/^.*\/wiki\/|>$/g, "")).replaceAll("_", " ") : "";
    const item = { id: qid(i), links: +links, ro: commas(text(ro)), en: text(en) || text(mul), mul: text(mul), inRo: Boolean(inRo), title, latin: text(latin), alt: [], native: [] };
    if (item.id && keep(item)) items.set(item.id, item);
  }
  for await (const [i, a] of rows(`${name}.alt`)) items.get(qid(i))?.[a.endsWith("@ro") ? "alt" : "native"].push(text(a));
  return [...items.values()];
}

// ---------- adunare ----------

const CANDIDATES = Object.fromEntries(CATEGORIES.map((c) => [c.id, []]));
const idOf = (cat, name) => toKey(stripPrefix(cat, normalize(name)));

/** Scoate dezambiguizările: „Bradu, Buzău”, „Cerna (Dunăre)”. */
const clean = (s) => s.replace(/\s*\(.*?\)/g, "").split(/[,;/]/)[0].replace(/\s+/g, " ").trim();
const isName = (s) => /^[\p{Script=Latin}][\p{Script=Latin}\d .'’‘ʻʼ-]*$/u.test(s) && s.length <= MAX_ANSWER && s.split(" ").length <= 5;
const capital = (s) => s.charAt(0).toLocaleUpperCase("ro") + s.slice(1);

/** Notorietatea minimă pentru denumiri de două litere: altfel orice silabă ar fi un răspuns bun. */
const SHORT = { orase: 40_000, munti: 40, ape: 40, nume: 500, plante: Infinity, animale: Infinity };

function add(cat, names, score, source) {
  const good = names.filter(Boolean).map(clean).filter((n) => {
    const { length } = idOf(cat, n);
    return isName(n) && !/^[A-Z]{2,4}$/.test(n) && (length > 2 || (length === 2 && score >= SHORT[cat]));
  });
  if (good.length) CANDIDATES[cat].push({ name: capital(good[0]), aliases: good.slice(1), score, source });
}

// ---------- țări ----------

async function countries() {
  // Sub 220 de ediții Wikipedia rămân state istorice și teritorii nerecunoscute; Imperiul Otoman e singura excepție de deasupra.
  const items = await wikidata("tari", (x) => x.links >= 222 && x.ro && x.ro !== "Imperiul Otoman");
  for (const x of items) add("tari", [x.ro, ...x.alt.filter((a) => toKey(a).length >= 4 && !/^țara /i.test(a))], x.links, x.id);
}

// ---------- orașe ----------

const NOT_CITY = /^(municipalitatea|comuna|districtul|județul|provincia|regiunea|comitatul|cantonul|prefectura|raionul|arondismentul|insula|zona|aeroportul|statul|departamentul|parohia|guvernoratul|voievodatul|powiat|gmina|satul)\b|\b(county|district|province|region|municipality|raion|prefecture)\b/i;

async function cities(old) {
  const byGeo = new Map();
  const items = await wikidata("orase", () => true);
  const romanian = await wikidata("orase_ro", () => true);
  const all = new Map([...items, ...romanian].map((x) => [x.id, x]));
  for await (const [i, geo] of rows("orase.geo")) {
    const x = all.get(qid(i));
    const id = text(geo) || geo;
    if (x && !(byGeo.get(id)?.links > x.links)) byGeo.set(id, x);
  }
  // La unele orașe mari (Napoli, Veneția) Wikidata leagă GeoNames de comună, nu de oraș: le regăsim după nume.
  const byName = new Map();
  for (const x of items) for (const k of [x.en, x.mul].map(toKey)) if (k && x.links >= 80 && !(byName.get(k)?.links > x.links)) byName.set(k, x);
  for (const x of romanian) add("orase", [x.ro || x.en, ...x.alt], 1e6 + x.links, x.id);

  for (const line of readFileSync(new URL("cities5000.txt", CACHE), "utf8").split("\n")) {
    const [id, name, ascii, , , , , code, country, , , , , , population] = line.split("\t");
    // Fără cartiere, foste localități sau sate; orașele din România vin doar din lista oficială de mai sus.
    if (!/^PPL(A\d?|C|G|S|L)?$/.test(code) || country === "RO") continue;
    let x = byGeo.get(id);
    const namesake = population >= 50_000 && byName.get(toKey(ascii));
    if (namesake && namesake.links > (x?.links ?? 0)) x = namesake;
    const links = x?.links ?? 0;
    const keep = population >= 50_000 || links >= 60 || code === "PPLC" || (country === "MD" && code.startsWith("PPLA"))
      || old.has(toKey(name)) || (x?.ro && old.has(toKey(x.ro)));
    if (!keep) continue;
    const labels = x ? [x.ro, country === "MD" ? commas(name) : name, ascii, x.en, ...x.alt, ...(links >= 100 ? [x.mul, ...x.native] : [])] : [name, ascii];
    add("orase", labels.filter((l) => l && !NOT_CITY.test(l)), links * 1000 + population / 1000, x ? `${x.id} GN${id}` : `GN${id}`);
  }
}

// ---------- munți și ape ----------

const NOT_MOUNTAIN = /\b(insula|grupa|craterul|depresiunea|podișul|câmpia|pasul|island|islands|crater|depression|plateau|tableland|basin|valley|mons|montes|plain|valley|desert|reef|caldera|nj\d+)\b/i;
const NOT_WATER = /\b(insula|portul|baza|delta|peninsula|barajul|island|islands|harbou?r|base|port|dam|delta|wetland|marsh|swamp|valley|aqueduct|apeductul|wadi)\b/i;

/** Denumirea engleză fără termenul generic: „Lake Tekapo” → „Tekapo”, „Gulf of Maine” → „Maine”. */
const withoutEnglish = (s) => {
  const bare = stripEnglish(s);
  return DESCRIPTIVE.test(bare) ? s : bare; // „Red Mountain” nu devine „Red”
};
const DESCRIPTIVE = /^(black|white|red|green|blue|yellow|little|big|great|low|lower|high|north|south|east|west|central|middle|upper|outer|inner|rocky|grand|old|new|long|round|the|bald|sugar|jack|castle|table|eagle|bear|elephant|burning|razor|elk|owl|ox)$/i;
const stripEnglish = (s) => s
  .replace(/^(mount|mt\.?|lake|river|loch|lough|(gulf|bay|strait|straits|sea) of( the)?) /i, "")
  .replace(/ (mountains?|range|massif|hills|peak|volcano|river|lake|lakes|reservoir|bay|gulf|falls|waterfall|canal|strait|sea|ocean|sound|channel|creek|lagoon)$/i, "");

async function geography(cat, bad, keep) {
  for (const x of await wikidata(cat, (x) => (x.ro || x.en) && !bad.test(`${x.ro} ${x.en}`) && keep(x))) {
    const names = [x.ro, x.en && withoutEnglish(x.en), ...x.alt, ...x.native].filter(Boolean).map(clean);
    // „Munții Făgărașului”, „Munții Lotrului” → și „Făgăraș”, „Lotru”
    for (const n of names.filter((n) => /ului$/.test(n))) names.push(n.replace(/ului$/, ""), n.replace(/ului$/, "u"));
    add(cat, names, x.links + (x.inRo ? 30 : 0), x.id);
  }
}

// ---------- plante și animale ----------

const wiktionary = readFileSync(new URL("wiktionary.jsonl", CACHE), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const nouns = new Set(wiktionary.filter((e) => e.pos === "noun").map((e) => e.w));
const isNoun = (n) => nouns.has(n.toLocaleLowerCase("ro"));

const TAXON_RANK = /(aceae|ales|idae|inae|formes|oidea|opsida|phyta|mycota)$/i;
const NOT_PLANT = /^(ciuperc|buret|trufă|gheb|zbârciog|hrib|cultur|lichen|legume |urechea lui iuda)|remarcabil/i;
const NOT_COMMON = /[×✕"“”‘’'\d]|\b(var|subsp|ssp|sp|f|cf)\./;

async function species(cat, extras, minGenus, old) {
  const english = new Map();
  for await (const [i, a] of rows("taxoni.eng")) english.set(qid(i), [...(english.get(qid(i)) ?? []), text(a)]);
  const dinosaurs = new Set();
  if (cat === "animale") {
    for await (const [i] of rows("genuri.dinozauri")) dinosaurs.add(qid(i));
    for await (const [i] of rows("genuri.pasari")) dinosaurs.delete(qid(i));
  }
  const taxa = await wikidata(cat, (x) => x.links >= 6 || (x.links >= 2 && x.ro && x.latin && x.ro !== x.latin));
  const genera = new Set();
  for await (const [i] of rows("genuri")) genera.add(qid(i));
  const latin = new Set();
  const genusNames = new Set();
  for await (const row of rows(`${cat}.items`)) {
    const name = normalize(text(row[7]));
    latin.add(name.replaceAll(" ", ""));
    genusNames.add(name.split(" ")[0]);
  }
  // „Panda roșie” începe cu un gen latin, dar diacriticele și prepozițiile arată că e denumire românească.
  const isLatin = (n) => latin.has(toKey(n)) || TAXON_RANK.test(n)
    || (n.includes(" ") && genusNames.has(normalize(n).split(" ")[0]) && !/[ăâîșț]| (cu|de|din|a|al|lui) /i.test(n));

  for (const x of taxa) {
    const common = [x.ro, x.title, ...x.alt].map(clean).filter((n) => n && !NOT_COMMON.test(n) && !isLatin(n) && !(cat === "plante" && NOT_PLANT.test(n)))
      // Același nume în engleză și necunoscut în Wiktionary: de obicei un nume latin vechi, nu unul popular.
      .filter((n) => x.links >= 25 || isNoun(n) || toKey(n) !== toKey(x.en));
    // Numele latin al speciei și numele englez doar dacă erau deja în dicționarul vechi: „Rosa canina”, „Boa constrictor”, „Papaya”.
    if (x.links >= 6 && old.has(toKey(x.latin))) common.push(x.latin);
    common.push(...(english.get(x.id) ?? []).filter((n) => toKey(n).length >= 4 && old.has(toKey(n))));
    const genus = (genera.has(x.id) && x.links >= minGenus) || dinosaurs.has(x.id) ? [x.latin] : [];
    // „Stegosaurus” → „Stegozaur”, „Tyrannosaurus” → „Tiranozaur”
    if (/saurus$/.test(x.latin) && dinosaurs.has(x.id)) genus.push(x.latin.replace(/saurus$/, "zaur").replaceAll("y", "i").replaceAll("nn", "n"));
    if (common.length || genus.length) add(cat, [...common, ...genus], x.links, x.id);
  }
  const plants = new Set(CANDIDATES.plante.flatMap((c) => [c.name, ...c.aliases]).map(toKey));
  for (const name of extras) {
    for (const x of await wikidata(name, (x) => x.ro)) {
      // „grupuri” amestecă plante, microbi și animale celebre: rămân doar substantivele comune care nu sunt plante.
      if (name === "grupuri" && (!isNoun(x.ro) || plants.has(toKey(x.ro)))) continue;
      // Copaci celebri și soiuri obscure
      if (name === "culturi" && x.links < 15 && !isNoun(x.ro)) continue;
      add(cat, [x.ro, ...x.alt].filter((n) => !NOT_COMMON.test(n) && !isLatin(n) && !(cat === "plante" && NOT_PLANT.test(n))), x.links, x.id);
    }
  }
}

const WIKT_PLANTS = /\b(plants?|trees|shrubs|flowers|fruits|vegetables|herbs|grains|grasses|oaks|conifers|crucifers|composites|berries|thistles|alliums|nuts|brassicas|nightshades|poppies|solanums|sedges|brambles|roses|legumes|maples|sages|artemisias|ferns|mosses|succulents|grapevines|peppers|spurges|orchids|horsetails|mints|radishes|willows and poplars|daturas)$/i;
const WIKT_ANIMALS = /^(animals|.*\b(birds|fish|beetles|bugs|apes|monkeys|ungulates|finches|larks|warblers|orioles)|(male|female|baby) animals|mammals|insects|reptiles|amphibians|dogs|cats|horses|cattle|sheep|pigs|goats|chickens|fowls|poultry|bovines|equids|felids|canids|ursids|hyaenids|mustelids|herpestids|procyonids|cervids|camelids|antelopes|panthers|wolves|foxes|rodents|murids|cricetids|caviomorphs|soricomorphs|erinaceids|rabbits|hares|bats|elephants|primates|hominids|prosimians|marsupials|monotremes|anteaters and sloths|whales|cetaceans|delphinids|pinnipeds|dugongs and manatees|columbids|corvids|croakers|owls|eagles|vultures|storks|herons|ibises and spoonbills|cuckoos|parrots|penguins|ratites|geese|ducks|swans|anatids|rallids|starlings|swallows|thrushes|tits|wrens|grouse|woodpeckers|hummingbirds|coraciiforms|piciforms|muscicapids|pipits and wagtails|hoopoes and hornbills|lizards|snakes|turtles|crocodilians|anurans|frogs|toads|salamanders|sharks|eels|herrings|catfish|pikes.*|cyprinids|salmonids|gadiforms|scombroids|characins|perch and darters|mollusks|bivalves|cephalopods|cnidarians|echinoderms|annelids|crustaceans|decapods|isopods|arachnids|spiders|mites and ticks|moths|butterflies|ants|bees|vespids|dipterans|mosquitoes|aphids|cicadas|mayflies|cockroaches|crickets and grasshoppers|dragonflies and damselflies|scarabaeoids)$/i;
const DOUBTFUL = ["slang", "figuratively", "derogatory", "obsolete", "vulgar", "in-plural", "form-of", "diminutive", "augmentative"];


/** Cuvintele românești pentru care Wiktionary confirmă categoria: prin temă sau prin numele englez al unei specii. */
async function commonWords(cat, themes, old) {
  const english = new Map();
  const links = new Map();
  const learn = (name, n) => { if (name) english.set(toKey(name), Math.max(english.get(toKey(name)) ?? 0, n)); };
  for await (const [i, n, , en] of rows(`${cat}.items`)) {
    if (+n < 6) continue;
    links.set(qid(i), +n);
    learn(text(en), +n);
  }
  for await (const [i, a] of rows("taxoni.eng")) if (links.has(qid(i))) learn(text(a), links.get(qid(i)));
  const bySynonym = new Map();
  for (const { w, pos, senses, cat: ecat } of wiktionary) {
    if (pos !== "noun" || !isName(w)) continue;
    for (const s of senses) {
      if (!s.g || s.form || s.tags?.some((t) => DOUBTFUL.includes(t))) continue;
      const themed = [...s.cat, ...ecat].some((c) => themes.test(c) && !/^(Romanian|Pages)/.test(c));
      const gloss = s.g.replace(/\(.*?\)/g, "").split(/[;,]/)[0].replace(/^(an?|the) /, "").trim();
      const found = english.get(toKey(gloss)) ?? english.get(toKey(gloss.replace(/ (tree|plant|flower|fruit|bird)$/, ""))) ?? 0;
      // Glosa singură nu ajunge („macara” = crane): cerem și o temă sau prezența în dicționarul vechi.
      if (!(themed && (found || !/ (of|for|with|from|in) /.test(s.g))) && !(found && old.has(toKey(w)))) continue;
      const key = toKey(gloss);
      if (!bySynonym.has(key)) bySynonym.set(key, { names: [], links: found });
      bySynonym.get(key).names.push(w);
      break;
    }
  }
  for (const { names, links } of bySynonym.values()) add(cat, names, links / 1000, "wikt");
}

/** Singular ↔ plural, din tabelele de flexiune Wiktionary. */
const inflections = new Map();
for (const { w, pos, forms } of wiktionary) {
  if (pos !== "noun") continue;
  const plurals = forms.filter(([f, tags]) => (tags === "plural" || tags === "accusative indefinite nominative plural") && isName(f)).map(([f]) => f);
  for (const p of new Set(plurals)) {
    if (toKey(p) === toKey(w)) continue;
    inflections.set(toKey(w), [...(inflections.get(toKey(w)) ?? []), p]);
    inflections.set(toKey(p), [...(inflections.get(toKey(p)) ?? []), w]);
  }
}

// ---------- prenume ----------

async function givenNames(old) {
  const use = new Map();
  const useRo = new Map();
  for (const [name, map] of [["nume.use", use], ["nume.useRo", useRo]]) for await (const [i, n] of rows(name)) map.set(qid(i), +n.replace(/\D.*$/, "") || +text(n));
  for (const x of await wikidata("nume", (x) => (useRo.get(x.id) ?? 0) >= 2 || (use.get(x.id) ?? 0) >= 60
    // Prenumele rare rămân dacă erau în dicționarul vechi și chiar sunt purtate de cineva.
    || (old.has(toKey(x.ro || x.en)) && ((useRo.get(x.id) ?? 0) >= 1 || (use.get(x.id) ?? 0) >= 25)))) {
    const name = [x.ro, x.en].map(clean).find((n) => isName(n) && !/\./.test(n));
    if (name) add("nume", [name], (useRo.get(x.id) ?? 0) * 1000 + use.get(x.id), x.id);
  }
  for (const { w, pos, senses, cat } of wiktionary) {
    if (pos === "name" && [...cat, ...senses.flatMap((s) => s.cat)].some((c) => /^Romanian .*given names$/.test(c))) add("nume", [w], 1, "wikt");
  }
}

// ---------- unificare ----------

/** O cheie aparține unei singure entități: întâi numele canonice, în ordinea notorietății, apoi aliasurile. */
function merge(cat, manual) {
  const owner = new Map();
  const removed = new Set((manual.remove ?? []).map((n) => idOf(cat, n)));
  const entities = [];
  const claim = (key, e) => {
    if (key.length < 2 || removed.has(key) || owner.has(key)) return;
    owner.set(key, e);
    e.keys.push(key);
  };
  const create = (name, source) => {
    const e = { name, source, keys: [] };
    entities.push(e);
    claim(idOf(cat, name), e);
    return e;
  };

  for (const line of manual.add ?? []) {
    const [name, ...aliases] = line.split("|");
    const e = create(name, "manual");
    for (const a of aliases) claim(idOf(cat, a), e);
  }
  const candidates = CANDIDATES[cat].sort((a, b) => b.score - a.score);
  const pending = [];
  for (const c of candidates) {
    const key = idOf(cat, c.name);
    if (removed.has(key)) continue;
    const known = owner.get(key);
    // Același nume: completăm sursa entității manuale; altfel e un omonim mai puțin cunoscut și îl ignorăm.
    if (known) {
      if (known.source !== "manual" && c.source !== "wikt") continue;
      if (known.source === "manual") known.source = `manual ${c.source}`;
      pending.push([known, c.aliases]);
    } else pending.push([create(c.name, c.source), c.aliases]);
  }
  for (const [e, aliases] of pending) for (const a of aliases) claim(idOf(cat, a), e);
  if (cat === "plante" || cat === "animale") {
    for (const e of entities) for (const k of [...e.keys]) for (const f of inflections.get(k) ?? []) claim(toKey(f), e);
  }
  // O linie manuală al cărei nume e deja alias la alta ar da două id-uri aceluiași răspuns.
  const clash = entities.filter((e) => e.keys[0] !== idOf(cat, e.name)).map((e) => e.name);
  if (clash.length) throw new Error(`${cat}: denumiri deja folosite ca alias sau excluse: ${clash.join(", ")}`);
  return entities;
}

// ---------- rulare ----------

const manual = JSON.parse(readFileSync(new URL("data/dictionary-manual.json", ROOT), "utf8"));
// Dicționarul de dinainte de M2: a doua dovadă pentru intrările pe care o sursă le confirmă doar parțial.
const previous = JSON.parse(execFileSync("git", ["show", "b85c3c6:data/answers.seed.json"], { cwd: fileURLToPath(ROOT) }));
const old = Object.fromEntries(Object.entries(previous).map(([cat, list]) => [cat, new Set(list.map(toKey))]));

await countries();
await cities(old.orase);
await geography("munti", NOT_MOUNTAIN, (x) => (x.ro && (x.inRo || x.links >= 5)) || x.links >= 15 || (x.links >= 5 && old.munti.has(idOf("munti", withoutEnglish(x.en)))));
await geography("ape", NOT_WATER, (x) => (x.ro && x.links >= (x.inRo ? 4 : 5)) || x.links >= 15);
await species("plante", ["culturi"], 20, old.plante);
await commonWords("plante", WIKT_PLANTS, old.plante);
await species("animale", ["rase", "grupuri"], 25, old.animale);
await commonWords("animale", WIKT_ANIMALS, old.animale);
await givenNames(old.nume);

const runtime = {};
const table = ["categorie\tdenumire\taliasuri\tsursă"];
for (const { id: cat } of CATEGORIES) {
  const entities = merge(cat, manual[cat] ?? {}).sort((a, b) => a.name.localeCompare(b.name, "ro"));
  runtime[cat] = {};
  for (const e of entities) {
    const own = idOf(cat, e.name);
    table.push([cat, e.name, e.keys.filter((k) => k !== own).join("|"), e.source].join("\t"));
    for (const letter of new Set(e.keys.map((k) => k[0].toUpperCase()))) {
      const keys = e.keys.filter((k) => k !== own && k[0].toUpperCase() === letter);
      (runtime[cat][letter] ??= []).push([e.name, own, ...keys].join("|"));
    }
  }
  for (const letter in runtime[cat]) runtime[cat][letter] = runtime[cat][letter].join("\n");
  console.log(cat.padEnd(8), String(entities.length).padStart(6), "entități", String(entities.reduce((n, e) => n + e.keys.length - 1, 0)).padStart(6), "aliasuri");
}
writeFileSync(new URL("data/dictionary.tsv", ROOT), table.join("\n") + "\n");
writeFileSync(new URL("data/dictionary.json", ROOT), JSON.stringify(runtime, null, 1) + "\n");
