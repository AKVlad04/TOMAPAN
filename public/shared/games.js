// Catalogul jocurilor, comun serverului și interfeței: ce scrie pe prezentare, câți jucători și ce se poate configura.
// Un joc devine jucabil când primește `settings` aici, un motor în src/games/ și ecrane în public/games/.
import { CATEGORIES, SETTINGS } from "./rules.js";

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
  fulger: { name: "Fulger", short: "Cinci secunde pe categorie.", long: "Apare o categorie. Ai cinci secunde să scrii ceva, orice, numai să fie bun.", players: [2, 10], minutes: 3, rules: ["Categoria și litera apar odată.", "Primul răspuns valid ia bonus.", "Ce nu e gata la zero nu se pune."] },
  maraton: { name: "Maraton", short: "Un minut, cât mai multe răspunsuri.", long: "O singură categorie și un minut întreg. Scrii până te lasă degetele.", players: [1, 10], minutes: 4, rules: ["O categorie, toate literele.", "Fiecare răspuns valid e un punct.", "Repetările nu se numără."] },
  bomba: { name: "Bomba", short: "Răspunde și pasează bomba.", long: "Ai bomba în mână și fitilul arde. Scrii un răspuns bun și o arunci la următorul.", players: [3, 10], minutes: 5, rules: ["Bomba sare la alt jucător după fiecare răspuns valid.", "Nimeni nu știe cât mai arde fitilul.", "Cui îi explodează în mână pierde o viață."] },
  telepatie: { name: "Telepatie", short: "Scrie ce scriu și ceilalți.", long: "Nu cauți răspunsul bun, cauți răspunsul la care se gândește toată lumea.", players: [3, 10], minutes: 5, rules: ["Toți văd aceeași categorie.", "Primești câte un punct pentru fiecare om cu același răspuns.", "Fără semne pe sub masă."] },
  unic: { name: "Unic", short: "Doar răspunsurile unice punctează.", long: "Dacă a mai scris cineva același lucru, nu ia nimeni nimic. Caută mai departe de primul gând.", players: [3, 10], minutes: 6, rules: ["Răspunsurile identice se anulează.", "Unul singur ia tot.", "Dicționarul verifică ciudățeniile."] },
  supravietuire: { name: "Supraviețuire", short: "Trei vieți. Ultimul rămas câștigă.", long: "Fiecare răspuns greșit sau lipsă te costă o inimă. Ai trei.", players: [2, 10], minutes: 7, rules: ["Pornești cu trei inimi.", "Timpul scade la fiecare rundă.", "Cine rămâne fără inimi trece pe margine."] },
  lant: { name: "Lanț", short: "Ultima literă devine prima.", long: "Fiecare cuvânt începe cu litera la care s-a terminat cel dinainte.", players: [2, 8], minutes: 4, rules: ["Cuvintele nu se repetă.", "Lanțul rupt costă un punct.", "Lanțul lung dă bonus."] },
  alfabet: { name: "Cucerește alfabetul", short: "Capturează litere.", long: "Fiecare literă are un stăpân: cine dă răspunsul cel mai bun pe ea.", players: [2, 6], minutes: 8, rules: ["Alegi litera pe care ataci.", "Litera câștigată rămâne a ta până o ia altul.", "La final numeri literele."] },
  licitatie: { name: "Licitația", short: "Promite câte răspunsuri poți da.", long: "Licitezi câte răspunsuri poți scrie. Cine promite cel mai mult trebuie să se și țină de cuvânt.", players: [3, 8], minutes: 6, rules: ["Licitația crește din unu în unu.", "Câștigătorul scrie singur.", "Promisiunea neținută dă puncte celorlalți."] },
  ultimul: { name: "Ultimul rămas", short: "Unul iese la fiecare rundă.", long: "La fiecare rundă dispare un scaun. Cel mai lent rămâne în picioare.", players: [4, 10], minutes: 6, rules: ["Cel mai lent iese.", "Cei ieșiți pot vota.", "Finala se joacă în doi."] },
  ghiceste: { name: "Ghicește", short: "Descoperă cuvântul din indicii.", long: "Indiciile apar pe rând. Cu cât ghicești mai devreme, cu atât iei mai mult.", players: [2, 10], minutes: 5, rules: ["Cinci indicii, de la vag la evident.", "O singură încercare pe indiciu.", "Punctele scad cu fiecare indiciu."] },
};

/** Restul catalogului e doar prezentat, cu „În curând”. */
export const playable = (mode) => Object.hasOwn(GAMES, mode) && Boolean(GAMES[mode].settings);
export const defaults = (mode) => Object.fromEntries(Object.entries(GAMES[mode].settings).map(([k, s]) => [k, s.default]));
