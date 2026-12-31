# TOMAPAN

Joc „Țări, Orașe, Munți, Ape, Plante, Animale, Nume” în timp real, pentru 2–10 prieteni, pe telefon.

## Pornire locală

Necesită Node.js 22.19 sau mai nou.

```
npm install
npm run dev
```

Pe calculator: `http://localhost:8787`. Pentru telefoane din aceeași rețea Wi-Fi, deschide pe **toate** dispozitivele, inclusiv la gazdă, adresa `http://192.168.x.x:8787` afișată în consolă, ca link-ul și codul QR să fie corecte.

`npm test` verifică motorul jocului.

Jocul public: https://tomapan.tomapan.workers.dev. Publicarea e descrisă în `docs/DEPLOY.md`.

## Structură

- `public/shared/rules.js` – categorii, litere, setări și pragurile STOP (configurarea jocului)
- `src/validation.js` – validarea răspunsurilor (aliasuri, prefixe geografice, greșeli de tastare); `src/text.js` – normalizarea
- `src/scoring.js` – punctaj și alegerea literei
- `src/game.js` – starea camerei, rundele, contestațiile și votul, gazda
- `src/games/` – regulile fiecărui joc; Bomba, Supraviețuire, Ultimul rămas, Lanț, Licitația, Cucerește alfabetul și Ghicește stau pe `knockout.js` (răspunsuri judecate pe loc, eliminări, clasament), Telepatie pe `rounds.js`, iar votul secret al categoriei e în `ballot.js`. Categoriile lor sunt alese în `public/shared/knockout.js`
- `src/party.js` – turneul Party: alegerea jocurilor, punctele după loc și trecerea dintre jocuri, peste motoarele neschimbate; regulile comune cu telefonul sunt în `public/shared/party.js`, iar ecranele în `public/party.js`
- `src/index.js` – Worker și Durable Objects: `Room` (conexiuni, salvare, alarmă), `Guard` (limitări, parole, căutarea în dicționar) și `Proposals` (propunerile dinainte de M8.2, mutate în D1 la prima deschidere a panoului)
- `src/words.js` – dicționarul administrat și propunerile din partide, în D1; `src/library.js` – dicționarul văzut din panou; `src/admin.js` și `public/admin.js` – panoul; `src/names.js` – numele ocupate și rezervate
- `src/reports.js` – raportările răspunsurilor din dicționar, în tabelul D1 `answer_reports`; nu influențează jocul
- `src/history.js` – fișa partidei și scrierea ei în D1, o singură dată, la final; `src/stats.js` – formulele statisticilor și istoricul; `migrations/` – tabelele D1
- `src/social.js` – prietenii, blocările și profilul public, în D1; `src/hub.js` – Durable Object-ul `Social`: prezența și invitațiile
- `public/` – interfața Arcade: `app.js` (ecranele și legătura cu camera), `reveal.js` (prezentarea animată a rezultatelor, calculată din ora serverului), `stats.js` (statistici și istoric), `social.js` (prieteni, fișa jucătorului, invitații), `react.js` (reacțiile din lobby), `ui.js` (tranziții, tastatură), `art.js` (logo, personaje, iconițe), `net.js` (reconectare), `pwa.js` și `sw.js` (instalarea și actualizarea aplicației); iconițele și sursele lor SVG sunt în `icons/`
- `data/dictionary.json` – dicționarul, folosit doar pe server (generat, nu se editează)
- `data/maraton.json` și `public/shared/categories.js` – răspunsurile și catalogul categoriilor de Maraton (generate din `data/maraton.txt`)
- `data/ghiceste/*.txt` – provocările din Ghicește, câte un fișier pe domeniu; `data/ghiceste.json` e generat din ele, iar `src/riddles.js` judecă răspunsurile. Fișierul rămâne pe server: clientul primește doar indiciile deja arătate
- `data/dictionary.tsv` – același dicționar, cu sursa fiecărei entități; licențele sunt în `data/SOURCES.md`

## Ce se poate vota

| Răspuns | La vot | Raportare |
| --- | --- | --- |
| Găsit în dicționar, inclusiv prin alias sau fără diacritice | nu | da |
| Corectat automat dintr-o greșeală de tastare | da, poate fi respins | nu |
| Necunoscut dicționarului | da, poate fi acceptat | nu |
| Gol sau cu altă inițială | nu | nu |

Regulile sunt `canContest` și `inDictionary` din `public/shared/rules.js`; serverul le aplică la fiecare contestație.

## Dicționar

Corecturile și adăugirile se fac în `data/dictionary-manual.json` (`"Denumire|alias|alias"`), apoi:

```
npm run dictionary
```

Prima rulare descarcă sursele în `.cache/` (aprox. 1 GB). Poate dura peste o oră, fiindcă serviciul QLever limitează interogările; dacă se întrerupe, reia de unde a rămas.

Categoriile de Maraton (`data/maraton.txt`, plus interogările din `scripts/dictionary/maraton.mjs`) se construiesc separat: `node scripts/dictionary/maraton.mjs`.

Provocările din Ghicește se reconstruiesc cu `node scripts/ghiceste.mjs`; cu `--surse` verifică și articolele Wikipedia trecute ca sursă.

Ce se aprobă sau se modifică din **Setări → Administrare** stă în D1 (tabelele `words` și `categories`), peste aceste fișiere: o regenerare nu le atinge, iar o aprobare se vede din runda următoare, fără deploy. Panoul îl are doar contul cu ID-ul din `ADMIN_ID` (`wrangler.jsonc`; local, în `.dev.vars`).
