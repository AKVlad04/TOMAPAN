// Forma de comparare a răspunsurilor. Folosită identic de joc și de scriptul care construiește dicționarul.

const LETTERS = { ł: "l", ø: "o", đ: "d", ð: "d", ß: "ss", æ: "ae", œ: "oe", ı: "i", þ: "th", ħ: "h", ŋ: "n", ə: "a" };

/** Litere mici fără diacritice, cuvinte separate printr-un spațiu. „Tîrgu” și „Târgu” dau același rezultat. */
export function normalize(s) {
  return String(s || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/(?<=\p{L})î(?=\p{L})/gu, "a")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[łøđðßæœıþħŋə]/g, (c) => LETTERS[c])
    .replace(/['’‘ʼʻ`´]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Cheia unei denumiri: fără spații, ca „Cluj-Napoca”, „Cluj Napoca” și „ClujNapoca” să fie același răspuns. */
export const toKey = (s) => normalize(s).replaceAll(" ", "");

const PREFIXES = {
  orase: /^(orasul|municipiul|statiunea) /,
  munti: /^(muntii|munti|muntele|munte|masivul|varful|varf|lantul|vulcanul|mount) /,
  ape: /^(lacul de acumulare|raul|rau|fluviul|fluviu|lacul|lacurile|lac|marea|oceanul|ocean|cascada|golful|stramtoarea|canalul|paraul|lake) /,
  insule: /^(insula|insulele) /, judete: /^(judetul|judet) /, limbi: /^(limba) /, "genuri-muzicale": /^(muzica) /, copaci: /^(pomul|copacul|arborele) /,
};
for (const c of ["orase-ro", "orase-europa", "capitale", "statiuni"]) PREFIXES[c] = PREFIXES.orase;
PREFIXES.rauri = PREFIXES.ape;

/** Elimină termenul geografic generic: „marea neagra” → „neagra”. „varful cu dor” rămâne: „cu dor” nu e un nume. */
export function stripPrefix(category, text) {
  const rest = text.replace(PREFIXES[category] ?? /^$/, "");
  return /^(cu|de|din|la|lui|sub|dintre|intre|fara) /.test(rest) ? text : rest;
}
