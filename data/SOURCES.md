# Sursele dicționarului

| Sursă | Folosită pentru | Licență |
|---|---|---|
| [Wikidata](https://www.wikidata.org) (prin [QLever](https://qlever.dev)) | țări, orașe, munți, ape, plante, animale, prenume, denumiri românești și originale | CC0 1.0 |
| [GeoNames](https://www.geonames.org) (`cities5000`) | orașe și populație | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Wiktionary](https://en.wiktionary.org), extras de [kaikki.org](https://kaikki.org/dictionary/Romanian/) | plurale, plante, animale și prenume uzuale în română | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `dictionary-manual.json` | aliasuri uzuale, stațiuni, excluderi | scris pentru acest proiect |
| `ghiceste/*.txt` | provocările din Ghicește; fiecare are trecut articolul Wikipedia pentru verificare | scris pentru acest proiect |
| `maraton.txt` | răspunsurile uzuale ale categoriilor de Maraton | scris pentru acest proiect |

Datele au fost filtrate, unificate și normalizate. Coloana `sursă` din `dictionary.tsv` arată originea fiecărei entități:
`Q…` = Wikidata, `GN…` = GeoNames, `wikt` = Wiktionary, `manual`. Pluralele provin din Wiktionary.

În `maraton.json`, fiecare categorie are răspunsurile separate pe surse: `scris` (din `maraton.txt`) și `wikidata`; pluralele vin tot din Wiktionary.

## La publicarea jocului

- GeoNames și Wiktionary cer atribuire vizibilă, cu linkuri. Ea este în subsolul paginii (`public/index.html`) și trebuie păstrată.
- Fiind derivat și din Wiktionary, dicționarul (`dictionary.tsv`, `dictionary.json`, `maraton.json`) se distribuie sub CC BY-SA 4.0. Codul jocului nu este afectat.
