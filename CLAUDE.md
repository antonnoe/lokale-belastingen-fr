# CLAUDE.md

Repo: lokale-belastingen-fr

## Wat dit is
Rekentool "Wat kost mijn huis aan lokale belasting?": taxe foncière, huisvuilbelasting (TEOM), taxe d'habitation op een tweede woning met opslag (majoration) en beheerskosten (frais de gestion), per jaar, uit één getal van de aanslag (revenu cadastral). Statisch, geen sleutels, geen database, geen AI-aanroep.

## Opbouw
- `index.html`, `app.css`, `app.js` (schil), `kern.js` (rekenkern, zuivere functies), `zoek.js` (gemeenten zoeken, getallen lezen), `peil.js` (Peil-stempel), `peil-lezer.js` (leest `peil/waarden.json`)
- `tarieven/<dep>.json`, `tarieven/index.json`, `tarieven/meta.json`: tarieven per gemeente, vijf jaren, uit de DGFiP-dataset (Licence Ouverte 2.0). Alleen te wijzigen door `scripts/haal-tarieven-op.mjs`.
- `peil/waarden.json`: kopie van de Peil-parameters en -regels die de tool gebruikt (`scripts/sync-peil.mjs <peil-nl-fr/data>`).
- `test/`: `npm test` (kern, data, Peil). `.github/workflows/`: `ci.yml` (bij push en wekelijks), `tarieven.yml` (jaarlijks bijwerken, alleen commit bij geldige data en groene tests).
- `vercel.json`: iframe-toestemming (frame-ancestors) voor Infofrankrijk en Infopoche, cachekoppen.

## Harde regels
- Geen percentage of bedrag in de code: tarieven uit `tarieven/`, beheerskosten, herwaardering en bezwaartermijn uit `peil/waarden.json`. Ontbreekt een Peil-waarde, dan zegt de tool "niet geteld" en raadt niet.
- De tool leest nooit live een externe bron voor tarieven (test bewaakt dat).
- Invoer blijft op het toestel (localStorage). Geen persoonsnamen of persoonsgegevens in de tool.
- Tekst minimaal 16 px, klikvlakken minimaal 44 px, geen horizontaal scrollen op 390 px.
- Werk direct op main.

## Inbedding
- Iframe in Infofrankrijk; de tool meldt zijn hoogte met postMessage `{type:'if-iframe-height', height}` en, voor oudere luisteraars, `{type:'lokale-belastingen:hoogte', hoogte}`.
- Voorinvullen: `?insee=64213` of `?postcode=64250`. Module-weergave voor Infopoche: `?weergave=module`.
- Opslaan in DossierFrankrijk: zelfde mechanisme als Café Claude (POST naar `https://www.dossierfrankrijk.nl/api/pending`, daarna `/importeer?id=`); het adres van de tool moet in `allowedOrigins` van dossierfrankrijk staan.
