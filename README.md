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

## Structură

- `public/shared/rules.js` – categorii, litere, setări și pragurile STOP (configurarea jocului)
- `src/scoring.js` – dicționar, validare și punctaj
- `src/game.js` – starea camerei, rundele, gazda
- `src/index.js` – Worker și Durable Object: conexiuni, salvare, alarmă
- `public/` – interfața
- `data/answers.seed.json` – dicționarul, folosit doar pe server
