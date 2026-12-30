// Motoarele jocurilor, după numele din public/shared/games.js. Camera (src/game.js) ține locurile, gazda, invitațiile și lobby-ul;
// motorul primește camera și ora și răspunde de tot ce se întâmplă între Start și podium:
//   blank()                  câmpurile partidei, la valorile din lobby
//   start(room, now)         pornește; { error } dacă nu se poate
//   command(room, id, msg, now, ticked)   mesajele jucătorilor
//   expire(room, now)        a trecut room.deadline
//   check(room, now)         s-a schimbat cine e conectat sau a trecut timpul; true dacă s-a mers mai departe
//   leave(room, id, now), keeps(room, p)  cineva iese; îi păstrăm locul?
//   back(room, now), cheers(room, id)     opționale: a intrat cineva; poate trimite reacții în timpul partidei?
//   pool(room)               opțional: câte categorii are gazda la dispoziție; cu niciuna, partida nu pornește
//   conclude(room, now)      toți au plecat sau camera expiră
//   view(room), seat(room, p), mine(room, id)   ce se trimite tuturor, despre fiecare și doar lui `id`
// Cele cu puncte pe runde împart rounds.js; cele judecate pe loc, de eliminare, Licitația, Cucerește alfabetul și Ghicește, knockout.js. La final motorul pune room.phase = "finished" și partida în room.saves.
import { classic } from "./classic.js";
import { fulger } from "./fulger.js";
import { unic } from "./unic.js";
import { maraton } from "./maraton.js";
import { bomba } from "./bomba.js";
import { supravietuire } from "./supravietuire.js";
import { ultimul } from "./ultimul.js";
import { telepatie } from "./telepatie.js";
import { lant } from "./lant.js";
import { licitatie } from "./licitatie.js";
import { alfabet } from "./alfabet.js";
import { ghiceste } from "./ghiceste.js";

export const ENGINES = { classic, fulger, unic, maraton, bomba, supravietuire, ultimul, telepatie, lant, licitatie, alfabet, ghiceste };
