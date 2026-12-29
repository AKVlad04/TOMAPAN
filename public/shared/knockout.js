// Jocurile de eliminare (Bomba, Supraviețuire, Ultimul rămas): categoriile potrivite și timpii comuni serverului și telefonului.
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
/** Domeniile din care poate scoate gazda. */
export const FIELDS = Object.keys(DOMAINS).filter((d) => LIBRARY.some((c) => c.domain === d && ELIGIBLE.includes(c.id)));

/** Votul categoriei, mai scurt decât la Maraton (aceleași câmpuri ca CHOICE din rules.js). */
export const BALLOT = { lead: 500, ms: 6000, show: 1500, ready: 2600, options: 3, rerolls: 1 };
/** Bomba (ms): zborul spre următorul și cât are oricine după ce o prinde. */
export const BOMB = { flight: 700, grace: 2000 };
/** Supraviețuire: vieți cu care se pornește, răspunsuri la rând pentru una nouă. */
export const HEARTS = { most: 3, run: 5 };
/** Supraviețuire: 10 secunde în prima rundă, apoi câte una mai puțin, până la 4. */
export const limitOf = (round) => Math.max(4, 11 - round) * 1000;
export const CHAIRS_MS = 15_000;
export const FINAL_WINS = 2;
