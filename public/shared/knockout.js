// Jocurile judecate pe loc (Bomba, Supraviețuire, Ultimul rămas, Lanț, Licitația, Cucerește alfabetul): categoriile potrivite și timpii comuni serverului și telefonului.
// Aici un răspuns se judecă pe loc și fără vot, deci intră doar categorii obiective, cu dicționar bogat; cele deschise, de umor sau de nișă rămân la Maraton.
import { DOMAINS, LIBRARY } from "./categories.js";

const ids = (text) => text.trim().split(/\s+/);
/** Oricine găsește un răspuns în câteva secunde: singurele folosite la Supraviețuire, cât rămân destule. */
export const QUICK = ids(`tari orase plante animale nume tari-europa capitale judete orase-ro limbi fotbalisti echipe-fotbal sporturi filme seriale actori
  cantareti-romani cantareti instrumente fructe legume pasari flori copaci marci-auto haine-branduri tehnologie jocuri-video meserii haine`);
/** Cer puțină gândire: bune la Bomba și Ultimul rămas. */
const MORE = ids(`munti ape tari-asia tari-africa tari-america insule rauri monede state-sua fotbalisti-romani echipe-romania tenis animatie desene supereroi
  actori-romani trupe trupe-romanesti rapperi genuri-muzicale deserturi bauturi alcool mancaruri-lume condimente branzeturi rase-caini marine insecte
  modele-auto magazine aplicatii jocuri-societate jocuri-mobil personaje-jocuri`);
export const ELIGIBLE = [...QUICK, ...MORE];
/** Lanț: cele șapte originale și cele la care, după aproape orice răspuns, dicționarul are de unde continua cu ultima literă. */
export const CHAIN = ids(`tari orase munti ape plante animale nume capitale orase-ro limbi insule rauri monede fotbalisti fotbalisti-romani echipe-fotbal echipe-romania
  tenis filme seriale actori animatie desene supereroi cantareti cantareti-romani trupe trupe-romanesti rapperi genuri-muzicale mancaruri-lume pasari rase-caini
  marci-auto tehnologie aplicatii jocuri-video jocuri-societate jocuri-mobil personaje-jocuri meserii`);
/** Cucerește alfabetul: cele care dau o tablă cu cel puțin opt litere, fiecare cu destule răspunsuri uzuale. */
export const ALPHABET = [...ELIGIBLE.filter((id) => id !== "tari-america"), ...ids("statiuni obiective sportivi-romani antrenori formula1 mancaruri-romanesti")];
/** Domeniile din care poate scoate gazda. */
const fieldsOf = (list) => Object.keys(DOMAINS).filter((d) => LIBRARY.some((c) => c.domain === d && list.includes(c.id)));
export const FIELDS = fieldsOf(ELIGIBLE), CHAIN_FIELDS = fieldsOf(CHAIN), ALPHABET_FIELDS = fieldsOf(ALPHABET);

/** Votul categoriei, mai scurt decât la Maraton (aceleași câmpuri ca CHOICE din rules.js). */
export const BALLOT = { lead: 500, ms: 6000, show: 1500, ready: 2600, options: 3, rerolls: 1 };
/** Bomba (ms): zborul spre următorul și cât are oricine după ce o prinde. */
export const BOMB = { flight: 700, grace: 2000 };
/** Supraviețuire: vieți cu care se pornește, răspunsuri la rând pentru una nouă, ultima rundă în care mai vin și ultima dinaintea morții subite. */
export const HEARTS = { most: 3, run: 5, heal: 15, calm: 25 };
/** Supraviețuire: 10 secunde în prima rundă, apoi câte una mai puțin, până la 4. */
export const limitOf = (round) => Math.max(4, 11 - round) * 1000;
export const CHAIRS_MS = 15_000;
export const FINAL_WINS = 2;
/** Lanț: viețile și cât are fiecare la rândul lui. */
export const LINK = { lives: 3, ms: 10_000 };
/** Licitația (ms): o decizie, prezicerile, proba; oferta cea mai mare; punctele pentru fiecare răspuns promis și pentru o prezicere bună. */
export const AUCTION = { turn: 5000, guess: 10_000, ms: 120_000, most: 99, win: 3, lose: 1, right: 10 };
/** Cucerește alfabetul: cât ține runda (ms) și cât aduce o literă. */
export const CONQUEST = { ms: 120_000, points: 10 };
/** Ghicește: cât stă un indiciu până vine următorul (ms) și cât aduce răspunsul la fiecare. */
export const CLUES = { ms: 10_000, points: [100, 80, 60, 40, 20] };
