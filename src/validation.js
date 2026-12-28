// Validarea unui răspuns: entitate canonică, aliasuri, forme articulate și greșeli mici de tastare.
import dictionary from "../data/dictionary.json" with { type: "json" };
import { normalize, stripPrefix, toKey } from "./text.js";

const indexes = new Map();

/** cheie → { id, name }, din linii „Denumire|id|alias|alias”. Se construiește la prima folosire a literei: planul Free are 10 ms de CPU. */
function indexFor(category, letter) {
  const at = `${category}:${letter}`;
  let index = indexes.get(at);
  if (!index) {
    index = new Map();
    for (const line of (dictionary[category]?.[letter] ?? "").split("\n")) {
      const [name, ...keys] = line.split("|");
      const entity = { id: keys[0], name };
      for (const key of keys) index.set(key, entity);
    }
    indexes.set(at, index);
  }
  return index;
}

// „ursul” → „urs”, „leul” → „leu”, „câinele” → „câine”, „cafeaua” → „cafea”, „vulpea” → „vulpe”, „urșii” → „urși”
const ARTICLES = [[/ul$/, ""], [/l$/, ""], [/le$/, ""], [/ua$/, ""], [/(?<=[ei])a$/, "e"], [/ii$/, "i"]];
const ARTICLED = ["munti", "ape", "plante", "animale"];

function withoutArticle(category, text) {
  if (!ARTICLED.includes(category)) return [];
  const [first, ...rest] = text.split(" ");
  return ARTICLES.flatMap(([ending, replacement]) => {
    let word = first.replace(ending, replacement);
    if (word.endsWith("ee")) word = word.slice(0, -1);
    return word !== first && word.length >= 3 ? [[word, ...rest].join("")] : [];
  });
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz";
const MIN_TYPO = 5;
const MIN_SWAP = 7; // sub atât, o literă înlocuită dă prea des alt cuvânt: „Sahara” ≠ „Samara”

/** Toate cuvintele aflate la o singură greșeală de tastare, cu inițiala neatinsă. */
// shortcut: o singură greșeală per răspuns; de extins la două doar pentru denumiri lungi, dacă jucătorii o cer
function* typos(key) {
  for (let i = 1; i <= key.length; i++) {
    const head = key.slice(0, i);
    const tail = key.slice(i);
    if (tail) yield head + tail.slice(1);
    if (tail.length > 1) yield head + tail[1] + tail[0] + tail.slice(2);
    for (const c of ALPHABET) {
      yield head + c + tail;
      if (tail && key.length >= MIN_SWAP) yield head + c + tail.slice(1);
    }
  }
}

function correct(index, key) {
  if (key.length < MIN_TYPO) return null;
  const matches = new Set();
  for (const candidate of typos(key)) {
    if (candidate.length < MIN_TYPO || Math.max(candidate.length, key.length) <= MIN_TYPO) continue;
    const entity = index.get(candidate);
    if (entity) matches.add(entity);
  }
  return matches.size === 1 ? [...matches][0] : null;
}

/**
 * status: empty | valid | corrected (greșeală mică, `name` e forma corectă) | unknown | invalid. Ce se poate vota: canContest din rules.js.
 * `id` e același pentru toate variantele aceluiași răspuns; „!” separă un răspuns invalid („Kraków” la C) de entitatea corectă.
 * `accepted`: id-urile acceptate de jucători în partida curentă, pentru categoria dată; primesc `agreed`, fiindcă nu vin din dicționar.
 */
export function check(category, letter, value, accepted = []) {
  if (!String(value || "").trim()) return { status: "empty" };
  const text = normalize(value);
  const bare = stripPrefix(category, text);
  const initial = letter.toLowerCase();
  const index = indexFor(category, letter);

  const full = toKey(text);
  if (full.startsWith(initial) && index.has(full)) return { status: "valid", ...index.get(full) };
  const key = toKey(bare);
  const onlyGeneric = stripPrefix(category, `${text} x`) === "x"; // „Lacul”, fără nume
  if (!key.startsWith(initial) || key.length < 2 || onlyGeneric) return { status: "invalid", id: `!${key || String(value).trim()}` };
  for (const candidate of [key, ...withoutArticle(category, bare)]) {
    if (index.has(candidate)) return { status: "valid", ...index.get(candidate) };
  }
  if (accepted.includes(key)) return { status: "valid", agreed: true, id: key, name: String(value).trim() };
  const entity = correct(index, key);
  return entity ? { status: "corrected", ...entity } : { status: "unknown", id: key };
}

const TRUST = ["valid", "corrected", "unknown", "invalid"];
/** Fără literă impusă, la Maraton: contează inițiala răspunsului, cu termenul geografic din față sau fără el („Marea Neagră” e la N). */
export function checkFree(category, value, accepted) {
  const text = normalize(value), initials = new Set([text, stripPrefix(category, text)].map((s) => (s[0] ?? "a").toUpperCase()));
  return [...initials].map((letter) => ({ ...check(category, letter, value, accepted), letter })).sort((a, b) => TRUST.indexOf(a.status) - TRUST.indexOf(b.status))[0];
}
