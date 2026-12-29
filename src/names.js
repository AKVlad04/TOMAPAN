// Cine poate purta ce nume: username-urile sunt ale conturilor lor, iar denumirile oficiale nu sunt ale nimănui.
const LOOKALIKE = Object.fromEntries([..."авекмнорстухіјѕαβεικνορτυ"].map((c, i) => [c, "abekmhopctyxijsabeiknoptu"[i]])); // chirilice și grecești care arată ca ale noastre

/** Forma de comparare: fără spații, majuscule, diacritice, „@” sau semne invizibile. „ V L A D ” și „@vlad” sunt „vlad”. */
export const nameKey = (s) => String(s ?? "").normalize("NFKD").replace(/[\p{M}\p{Cf}\p{Z}\s@]/gu, "").toLowerCase().replace(/[α-ωа-яіјѕ]/g, (c) => LOOKALIKE[c] ?? c);

const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", $: "s", "!": "i" };
const OFFICIAL = "admin|administrator|administratia|administrare|moderator|system|sistem|tomapan";
const RESERVED = new RegExp(`^(${OFFICIAL}|echipa|oficial|official|suport|support|staff|bot)*(${OFFICIAL})(${OFFICIAL}|echipa|oficial|official|suport|support|staff|bot|ul)*$`);
/** „Admin”, „T0MAPAN”, „System 2”, „Administrator oficial”. */
export function isOfficial(name) {
  const plain = nameKey(name).replace(/[^\p{L}\d$!]/gu, "").replace(/\d+$/, "");
  return RESERVED.test(plain) || RESERVED.test(plain.replace(/[01345$!]/g, (c) => LEET[c]));
}

/** De ce nu poate purta contul `user` (sau un invitat, null) acest nume, ori null. `admin`: ID-ul administratorului. */
export async function nameRefusal(db, name, user, admin) {
  if (isOfficial(name) && (!user || user !== admin)) return `„${name}” e un nume rezervat. Alege altul.`;
  const owner = await db.prepare("SELECT id FROM users WHERE username = ?").bind(nameKey(name)).first();
  if (!owner || owner.id === user) return null;
  return user ? `„${name}” e username-ul altui cont. Alege alt nume.` : `„${name}” e username-ul unui cont. Intră în cont sau alege alt nume.`;
}
