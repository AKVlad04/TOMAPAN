# Publicarea TOMAPAN

Jocul rulează la **https://tomapan.tomapan.workers.dev**, pe Cloudflare: un Worker cu fișierele din `public/`, patru clase Durable Objects (SQLite) și baza D1 `tomapan`. Totul e gândit pentru planul Workers Free.

## O actualizare

```
npm install        # doar pe un calculator nou
npx wrangler login # doar dacă sesiunea a expirat
npm run deploy     # teste, migrările noi din D1, apoi publicarea
```

Apoi salvează în Git: `git push origin feature/tomapan-v3`. Push-ul singur nu publică nimic.

## Bine de știut

- **Publică între partide.** Publicarea repornește camerele: jucătorii se reconectează singuri în câteva secunde, fără să piardă partida.
- **Telefoanele se actualizează singure.** Versiunea nouă se descarcă în fundal și pornește pe ecranul de start; cine e într-o cameră o primește după ce iese. De aceea serverul trebuie să înțeleagă și clientul de dinainte.
- **Un fișier `.js` nou în `public/`** se adaugă și în lista din `public/sw.js`; `npm test` anunță dacă lipsește.
- **Baza de date** se schimbă doar printr-un fișier nou în `migrations/` (`0006_….sql`). Cele aplicate nu se modifică.
- **O clasă Durable Object nouă** cere o etapă nouă în `migrations` din `wrangler.jsonc`, cu `new_sqlite_classes`; planul Free nu acceptă altceva.

## Dacă ceva nu merge

- `npx wrangler tail` arată erorile în timp real.
- `npx wrangler rollback` revine la publicarea anterioară (codul, nu și baza de date).
- Limitele planului Free se resetează zilnic la 00:00 UTC. Depășirea lor oprește temporar jocul, nu produce costuri.
