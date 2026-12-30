// Validarea unui răspuns: entitate canonică, aliasuri, forme articulate și greșeli mici de tastare.
// Dicționarul de bază e în cod; ce a schimbat administratorul vine din D1 (words.js) și are prioritate.
import dictionary from "../data/dictionary.json" with { type: "json" };
import library from "../data/maraton.json" with { type: "json" };
import { normalize, stripPrefix, toKey } from "./text.js";

const indexes = new Map();

/** Cele șapte categorii originale au dicționarul pe litere; restul, întreg. */
export const isOriginal = (category) => Object.hasOwn(dictionary, category);
/** Răspunsurile de bază ale unei categorii, ca perechi [sursă, linii „Denumire|id|alias|alias”]. */
export const baseOf = (category) => (isOriginal(category) ? Object.values(dictionary[category]).map((text) => ["baza", text]) : Object.entries(library[category] ?? {}));

/** cheie → { id, name }. Se construiește la prima folosire a literei: planul Free are 10 ms de CPU. */
function indexFor(category, letter) {
  const at = `${category}:${letter ?? ""}`;
  let index = indexes.get(at);
  if (!index) {
    index = new Map();
    for (const line of (letter ? dictionary[category]?.[letter] ?? "" : baseOf(category).map(([, text]) => text).join("\n")).split("\n")) {
      const [name, ...keys] = line.split("|");
      const entity = { id: keys[0], name };
      for (const key of keys) index.set(key, entity);
    }
    indexes.set(at, index);
  }
  return index;
}

/** Dicționarul de bază, cu modificările administratorului deasupra: `extra` = { keys: cheie → entitate, own: id-urile pe care le ține el }. */
function over(index, extra) {
  if (!extra) return index;
  const get = (key) => {
    const base = index.get(key);
    return extra.keys.get(key) ?? (base && !extra.own.has(base.id) ? base : undefined);
  };
  return { get, has: (key) => Boolean(get(key)) };
}

/** Cheile sub care se găsește o formă scrisă. La categoriile originale, „Lacul X” e doar la X: litera contează în Clasic. */
export function keysOf(category, written) {
  const text = normalize(written), bare = toKey(stripPrefix(category, text));
  return [...new Set(isOriginal(category) ? [bare] : [toKey(text), bare, toKey(short(text))])].filter((k) => k.length > 1);
}
/** „o umbrelă” → „umbrelă” */
export const short = (text) => text.replace(/^(un|o|niste|the) (?=..)/, "");

// „ursul” → „urs”, „leul” → „leu”, „câinele” → „câine”, „cafeaua” → „cafea”, „vulpea” → „vulpe”, „urșii” → „urși”
const ARTICLES = [[/ul$/, ""], [/l$/, ""], [/le$/, ""], [/ua$/, ""], [/(?<=[ei])a$/, "e"], [/ii$/, "i"]];
const PLAIN = ["tari", "orase", "nume"]; // aici terminația face parte din nume

export function withoutArticle(category, text) {
  if (PLAIN.includes(category)) return [];
  const [first, ...rest] = text.split(" ");
  return ARTICLES.flatMap(([ending, replacement]) => {
    let word = first.replace(ending, replacement);
    if (word.endsWith("ee")) word = word.slice(0, -1);
    return word !== first && word.length >= 3 ? [[word, ...rest].join("")] : [];
  });
}

/** E cheia un răspuns știut, la orice categorie? Caută direct în text: indexul tuturor ar ține prea mult. */
export function isKnown(key) {
  const line = new RegExp(`\\|${key}(\\||\\n|$)`);
  return [...Object.keys(dictionary), ...Object.keys(library)].some((c) => baseOf(c).some(([, text]) => line.test(text)));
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

export function correct(index, key) {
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
 * `extra`: modificările administratorului la categorie, vezi over().
 */
export function check(category, letter, value, accepted = [], extra) {
  if (!String(value || "").trim()) return { status: "empty" };
  const text = normalize(value);
  const bare = stripPrefix(category, text);
  const initial = letter.toLowerCase();
  const index = over(indexFor(category, letter), extra);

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
/** Fără literă impusă, la Maraton. La categoriile originale contează inițiala, cu termenul geografic din față sau fără el („Marea Neagră” e la N). */
export function checkFree(category, value, accepted = [], extra) {
  const text = normalize(value), bare = stripPrefix(category, text);
  if (isOriginal(category)) {
    const initials = new Set([text, bare].map((s) => (s[0] ?? "a").toUpperCase()));
    return [...initials].map((letter) => ({ ...check(category, letter, value, accepted, extra), letter })).sort((a, b) => TRUST.indexOf(a.status) - TRUST.indexOf(b.status))[0];
  }
  if (!String(value || "").trim()) return { status: "empty" };
  const key = toKey(text), letter = (key[0] ?? "").toUpperCase(), index = over(indexFor(category), extra);
  if (key.length < 2) return { status: "invalid", id: `!${key || String(value).trim()}`, letter };
  for (const candidate of [key, toKey(bare), toKey(short(text)), ...withoutArticle(category, bare)]) {
    if (index.has(candidate)) return { status: "valid", ...index.get(candidate), letter };
  }
  const id = toKey(short(text)); // „o umbrelă” și „umbrelă” sunt același răspuns și când nu le știe dicționarul
  if (accepted.includes(id)) return { status: "valid", agreed: true, id, name: String(value).trim(), letter };
  const entity = correct(index, key);
  return entity ? { status: "corrected", ...entity, letter } : { status: "unknown", id, letter };
}

/** Mai știe dicționarul un răspuns care începe cu `letter` și nu e printre cele folosite (id-uri)? */
export function follows(category, letter, used, extra) {
  const first = letter.toLowerCase(), index = indexFor(category, isOriginal(category) ? letter : undefined), all = over(index, extra);
  const free = (key) => { if (!key.startsWith(first)) return false; const entity = all.get(key); return Boolean(entity) && !used.includes(entity.id); };
  return index.keys().some(free) || Boolean(extra?.keys.keys().some(free));
}
/** Cum rămâne scris un răspuns bun: așa cum l-a dat jucătorul, dacă dicționarul îl știe întocmai („Olanda”), altfel forma lui corectă. */
export function writtenAs(category, letter, value, { name }, extra) {
  const key = toKey(value), text = String(value).trim();
  if (key === toKey(name) || !over(indexFor(category, isOriginal(category) ? letter : undefined), extra).has(key)) return name;
  return text[0].toUpperCase() + text.slice(1);
}

/** Litera unui răspuns bun, fără termenul geografic sau articolul din față: „Insula Creta” e la C și „o umbrelă” la U, dar „O noapte furtunoasă” la O. */
export function initialOf(category, value, { letter }, extra) {
  if (isOriginal(category)) return letter;
  const text = normalize(value), bare = stripPrefix(category, text), whole = bare === text && over(indexFor(category), extra).has(toKey(text));
  return (whole ? text : short(bare))[0].toUpperCase();
}

/** Un răspuns judecat pe loc, în jocurile de eliminare. Cu literă, la categoriile din bibliotecă forma scrisă trebuie să înceapă cu ea. */
export function checkNow(category, letter, value, extra) {
  if (!letter) return checkFree(category, value, [], extra);
  if (isOriginal(category)) return check(category, letter, value, [], extra);
  const c = checkFree(category, value, [], extra), text = normalize(value);
  return c.status === "empty" || [text, stripPrefix(category, text), short(text)].some((s) => s.startsWith(letter.toLowerCase())) ? c : { status: "invalid", id: `!${c.id}` };
}
