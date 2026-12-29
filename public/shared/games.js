// Catalogul jocurilor, comun serverului și interfeței: ce scrie pe prezentare, câți jucători și ce se poate configura.
// Un joc devine jucabil când primește `settings` aici, un motor în src/games/ și ecrane în public/games/.
import { DOMAINS } from "./categories.js";
import { FIELDS } from "./knockout.js";
import { CATEGORIES, SETTINGS } from "./rules.js";

/** Domeniile scoase de gazdă, la jocurile de eliminare. */
const OPEN = { options: FIELDS, many: true, default: [] };

export const GAMES = {
  classic: {
    name: "Clasic", short: "Șapte categorii, o literă.", players: [2, 10], minutes: 10, settings: SETTINGS,
    long: "Țări, orașe, munți, ape, plante, animale, nume. Toți primiți aceeași literă și scrieți pe întrecute.",
    rules: [
      `STOP cere toate cele ${CATEGORIES.length} răspunsuri. De la jumătatea timpului ajung ${CATEGORIES.length - 1}, iar în ultimul sfert, ${CATEGORIES.length - 2}.`,
      "După STOP, ceilalți mai au câteva secunde, cât alege gazda.",
      "20 de puncte dacă doar tu ai răspuns corect, 10 dacă ai alt răspuns decât ceilalți, 5 dacă l-a mai scris cineva.",
      "Ce e în dicționar rămâne valabil. Răspunsurile corectate sau necunoscute se pot pune la vot.",
    ],
  },
  fulger: {
    name: "Fulger", short: "Cinci secunde pe categorie.", players: [2, 10], minutes: 5,
    settings: { rounds: { options: [1, 2, 3, 5, 7], default: 3 }, difficulty: SETTINGS.difficulty },
    long: "Categoriile vin una după alta, fiecare cu litera ei. Ai cinci secunde și nu te așteaptă nimeni.",
    rules: [
      "Cele șapte categorii se schimbă singure, la toți deodată. Fără STOP și fără întoarcere.",
      "20 de puncte dacă doar tu ai răspuns corect, 10 dacă ai alt răspuns decât ceilalți, 5 dacă l-a mai scris cineva.",
      "Ești primul cu răspuns corect la trei categorii la rând? De la a treia primești încă 5 puncte, la fiecare, cât ține seria.",
      "Seria se rupe când e altul primul sau când greșești, și pornește de la zero în fiecare rundă.",
    ],
  },
  unic: {
    name: "Unic", short: "Doar răspunsurile unice punctează.", players: [2, 10], minutes: 8,
    settings: { format: { options: ["toate", "una"], default: "toate" }, rounds: { options: [3, 5, 7, 10], default: 5 }, seconds: { options: [20, 30, 60, 90], default: 60 }, grace: SETTINGS.grace, difficulty: SETTINGS.difficulty },
    long: "Dacă a mai scris cineva același lucru, nu ia nimeni nimic. Caută mai departe de primul gând.",
    rules: [
      "Un răspuns corect pe care nu l-a mai scris nimeni aduce 10 puncte.",
      "Răspunsurile identice se anulează: 0 puncte pentru toți autorii lor, chiar dacă le-au scris altfel.",
      "Gazda alege: toate cele șapte categorii, ca în Clasic, sau una singură pe rundă.",
      "STOP merge ca în Clasic. Ce e în dicționar rămâne valabil, restul se poate pune la vot.",
    ],
  },
  maraton: {
    name: "Maraton", short: "O categorie, cât mai multe răspunsuri.", players: [2, 10], minutes: 5,
    // `without` e o listă: domeniile scoase de gazdă; cel puțin unul rămâne
    settings: { without: { options: Object.keys(DOMAINS), many: true, default: [] }, seconds: { options: [30, 60, 90, 120, 150, 180], default: 60 }, rounds: { options: [1, 2, 3, 5], default: 3 } },
    long: "Votați în secret o categorie din trei. Apoi scrii, trimiți, scrii iar, fără nicio literă impusă, până se termină timpul.",
    rules: [
      "Votul durează zece secunde. La egalitate alege norocul, iar dacă majoritatea cere „Altele”, vin alte trei categorii.",
      "10 puncte pentru un răspuns bun pe care nu l-a mai dat nimeni, 5 dacă l-a mai scris cineva.",
      "Răspunsurile greșite nu te costă nimic, dar afli de ele abia la final.",
      "Același răspuns scris de două ori, chiar și sub alt nume, se numără o singură dată.",
      "La categoriile deschise, ce nu știe dicționarul trece, dacă nu contestă nimeni.",
      "La final, fiecare poate pune la vot cel mult trei răspunsuri pe rundă.",
    ],
  },
  bomba: {
    name: "Bomba", short: "Răspunde și pasează bomba.", players: [2, 10], minutes: 6,
    settings: { without: OPEN, lives: { options: [1, 2, 3, 4, 5], default: 3 } },
    long: "Ai bomba în mână și fitilul arde. Scrii un răspuns bun din categorie și o arunci altcuiva.",
    rules: [
      "Votați categoria. Bomba pornește la un jucător ales la întâmplare.",
      "Un răspuns corect o trimite mai departe. Dacă greșești sau răspunsul s-a mai dat, rămâne la tine și încerci din nou.",
      "Fitilul ține între 20 și 45 de secunde. Cât mai are vezi doar după lungimea lui.",
      "Cine prinde bomba are măcar două secunde. Dacă fitilul se termină atunci, un răspuns bun o dezamorsează.",
      "Cui îi explodează în mână pierde o viață. Ultimul cu vieți câștigă.",
    ],
  },
  supravietuire: {
    name: "Supraviețuire", short: "Trei baloane. Timpul tot scade.", players: [2, 10], minutes: 5,
    settings: { without: OPEN },
    long: "Plutești ținut de trei baloane. Răspundeți toți deodată, iar timpul scade de la o rundă la alta.",
    rules: [
      "Zece secunde în prima rundă, apoi cu una mai puțin, până la patru. Mai târziu apar și litere.",
      "Orice răspuns bun te salvează, chiar dacă l-au dat și alții. Dacă greșești, mai încerci până expiră timpul.",
      "Fără răspuns bun, se sparge un balon.",
      "Cinci răspunsuri bune la rând aduc un balon înapoi, dar niciodată mai mult de trei.",
      "Dacă rămâneți toți deodată fără baloane, câștigă primul care răspunde bine.",
    ],
  },
  ultimul: {
    name: "Ultimul rămas", short: "Scaune muzicale cu răspunsuri.", players: [2, 10], minutes: 6,
    settings: { without: OPEN },
    long: "Mereu e un scaun mai puțin decât jucători. Un răspuns bun, pe care nu l-a mai dat nimeni, îți prinde unul.",
    rules: [
      "Primiți toți aceeași categorie și aveți cel mult 15 secunde.",
      "Un răspuns dat deja de altcineva e ocupat, chiar și sub alt nume. Încerci imediat altul.",
      "Cine rămâne singur în picioare iese. Dacă rămân mai mulți, se departajează între ei la altă categorie.",
      "Finala se joacă în doi, pe un scaun de aur: câștigă primul cu două confruntări.",
    ],
  },
  telepatie: { name: "Telepatie", short: "Scrie ce scriu și ceilalți.", long: "Nu cauți răspunsul bun, cauți răspunsul la care se gândește toată lumea.", players: [3, 10], minutes: 5, rules: ["Toți văd aceeași categorie.", "Primești câte un punct pentru fiecare om cu același răspuns.", "Fără semne pe sub masă."] },
  lant: { name: "Lanț", short: "Ultima literă devine prima.", long: "Fiecare cuvânt începe cu litera la care s-a terminat cel dinainte.", players: [2, 8], minutes: 4, rules: ["Cuvintele nu se repetă.", "Lanțul rupt costă un punct.", "Lanțul lung dă bonus."] },
  alfabet: { name: "Cucerește alfabetul", short: "Capturează litere.", long: "Fiecare literă are un stăpân: cine dă răspunsul cel mai bun pe ea.", players: [2, 6], minutes: 8, rules: ["Alegi litera pe care ataci.", "Litera câștigată rămâne a ta până o ia altul.", "La final numeri literele."] },
  licitatie: { name: "Licitația", short: "Promite câte răspunsuri poți da.", long: "Licitezi câte răspunsuri poți scrie. Cine promite cel mai mult trebuie să se și țină de cuvânt.", players: [3, 8], minutes: 6, rules: ["Licitația crește din unu în unu.", "Câștigătorul scrie singur.", "Promisiunea neținută dă puncte celorlalți."] },
  ghiceste: { name: "Ghicește", short: "Descoperă cuvântul din indicii.", long: "Indiciile apar pe rând. Cu cât ghicești mai devreme, cu atât iei mai mult.", players: [2, 10], minutes: 5, rules: ["Cinci indicii, de la vag la evident.", "O singură încercare pe indiciu.", "Punctele scad cu fiecare indiciu."] },
};

/** Restul catalogului e doar prezentat, cu „În curând”. */
export const playable = (mode) => Object.hasOwn(GAMES, mode) && Boolean(GAMES[mode].settings);
/** O listă e bună dacă are doar valori din catalog, fără repetări, și mai lasă ceva de jucat. */
export const allowed = ({ options, many }, value) => (many ? Array.isArray(value) && value.length < options.length && new Set(value).size === value.length && value.every((v) => options.includes(v)) : options.includes(value));
export const defaults = (mode) => Object.fromEntries(Object.entries(GAMES[mode].settings).map(([k, s]) => [k, s.default]));
