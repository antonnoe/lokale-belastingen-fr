// Haalt de tarieven lokale belastingen per gemeente op en schrijft statische bestanden.
//
// Bron: DGFiP, "Fiscalité locale des particuliers" (data.economie.gouv.fr, dataset
// fiscalite-locale-des-particuliers), Licence Ouverte 2.0 (Etalab). Postcodes: geo.api.gouv.fr
// (alleen hier gebruikt, nooit in de tool zelf).
//
// De tool leest nooit live. Dit script draait één keer per jaar (workflow tarieven.yml) en
// schrijft alleen als ALLE controles slagen; anders blijft de vorige versie ongemoeid en
// eindigt het script met een foutcode.
//
// Gebruik:
//   node scripts/haal-tarieven-op.mjs [--jaren 5] [--tot 2025] [--uit tarieven] [--invoer map]
//   --tot    nieuwste jaar (standaard: het nieuwste jaar in de dataset)
//   --invoer map met vooraf opgehaalde bestanden (jaar-2025.json, geo.json), voor tests
//
// Uitvoer in --uit: <dep>.json per departement, index.json (zoeklijst), meta.json.
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, renameSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

export const DATASET = 'fiscalite-locale-des-particuliers';
export const API = 'https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/' + DATASET;
export const BRON_PAGINA = 'https://data.economie.gouv.fr/explore/dataset/' + DATASET + '/';
export const GEO_API = 'https://geo.api.gouv.fr/communes?fields=nom,code,codesPostaux,codeDepartement,population';
export const LICENTIE = 'Licence Ouverte 2.0 (Etalab)';

// Volgorde van de getallen per gemeente en jaar in de uitvoer.
export const VELDEN = ['tfb', 'tfnb', 'teom', 'th', 'th_gemeente', 'majoratie'];
// Veldnamen in de dataset.
export const BRONVELDEN = ['exercice', 'dep', 'libdep', 'insee_com', 'libcom', 'q03',
  'taux_global_tfb', 'taux_global_tfnb', 'taux_plein_teom', 'taux_global_th', 'h12vote',
  'ind_majothrs', 'thsurtaxrstau'];

export const MIN_GEMEENTEN_NIEUWSTE = 34000;
export const MIN_GEMEENTEN_OUDER = 33000;
export const MAX_TARIEF = 250; // procent; hoger is vrijwel zeker een fout in de bron
export const MAX_TARIEF_NIET_BEBOUWD = 1500; // onbebouwd kent in kleine gemeenten werkelijk hoge tarieven

const pauze = (ms) => new Promise((r) => setTimeout(r, ms));

async function haalOp(url, { pogingen = 4, tekst = true } = {}) {
  let laatste;
  for (let i = 1; i <= pogingen; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(180000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return tekst ? await res.text() : await res.json();
    } catch (e) {
      laatste = e;
      console.error(`Poging ${i} van ${pogingen} mislukt voor ${url.slice(0, 110)}: ${e.message}`);
      if (i < pogingen) await pauze(4000 * i);
    }
  }
  throw new Error('Ophalen mislukt na ' + pogingen + ' pogingen: ' + laatste.message);
}

export async function nieuwsteJaar() {
  const url = API + '/records?select=exercice&group_by=exercice&order_by=exercice%20desc&limit=3';
  const j = JSON.parse(await haalOp(url));
  const jaren = (j.results || []).map((r) => Number(r.exercice)).filter(Number.isFinite);
  if (!jaren.length) throw new Error('Geen jaren gevonden in de dataset');
  return Math.max(...jaren);
}

export async function haalJaarOp(jaar) {
  const sel = BRONVELDEN.join(',');
  const url = API + '/exports/json?where=' + encodeURIComponent(`exercice="${jaar}"`) + '&select=' + encodeURIComponent(sel);
  return JSON.parse(await haalOp(url));
}

export async function haalGeoOp() {
  return JSON.parse(await haalOp(GEO_API));
}

export async function haalDepartementenOp() {
  return JSON.parse(await haalOp('https://geo.api.gouv.fr/departements?fields=nom,code'));
}

const getal = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/** Controleert en verkleint één jaar. Gooit bij een fout; geeft Map<insee, record> terug. */
export function verwerkJaar(rijen, jaar, { min }) {
  const fouten = [];
  if (!Array.isArray(rijen)) throw new Error(`Jaar ${jaar}: antwoord is geen lijst`);
  if (rijen.length < min) throw new Error(`Jaar ${jaar}: ${rijen.length} gemeenten, minder dan ${min}`);
  const uit = new Map();
  let teller = { teom: 0, tfb: 0, th: 0, majoOui: 0 };
  for (const r of rijen) {
    for (const v of BRONVELDEN) if (!(v in r)) throw new Error(`Jaar ${jaar}: veld ${v} ontbreekt in het bestand van de bron`);
    if (String(r.exercice) !== String(jaar)) fouten.push(`${r.insee_com}: ander jaar ${r.exercice}`);
    const insee = String(r.insee_com || '');
    if (!/^[0-9AB]{5}$/.test(insee)) { fouten.push(`ongeldige INSEE-code "${insee}"`); continue; }
    if (uit.has(insee)) { fouten.push(`dubbele INSEE-code ${insee}`); continue; }
    const tfb = getal(r.taux_global_tfb), tfnb = getal(r.taux_global_tfnb), teom = getal(r.taux_plein_teom);
    const th = getal(r.taux_global_th), thg = getal(r.h12vote);
    for (const [naam, w] of [['tfb', tfb], ['tfnb', tfnb], ['teom', teom], ['th', th], ['th_gemeente', thg]]) {
      if (w !== null && (!Number.isFinite(w) || w < 0 || w > (naam === 'tfnb' ? MAX_TARIEF_NIET_BEBOUWD : MAX_TARIEF))) fouten.push(`${insee}: ${naam} onmogelijk (${w})`);
    }
    let majo = null;
    if (r.ind_majothrs === 'OUI') {
      const p = getal(r.thsurtaxrstau);
      if (p === null || !(p >= 5 && p <= 60)) fouten.push(`${insee}: opslag OUI maar percentage "${r.thsurtaxrstau}" buiten 5 tot 60`);
      else { majo = p; teller.majoOui++; }
    } else if (r.ind_majothrs !== 'NON' && r.ind_majothrs !== null && r.ind_majothrs !== '') {
      fouten.push(`${insee}: ind_majothrs "${r.ind_majothrs}" onbekend`);
    }
    if (teom !== null) teller.teom++;
    if (tfb !== null) teller.tfb++;
    if (th !== null) teller.th++;
    uit.set(insee, {
      insee, dep: String(r.dep), libdep: r.libdep, naam: r.libcom, epci: r.q03 || null,
      w: [tfb, tfnb, teom, th, thg, majo],
    });
  }
  if (fouten.length > Math.max(5, rijen.length * 0.0005)) {
    throw new Error(`Jaar ${jaar}: te veel fouten in de bron (${fouten.length}), bijvoorbeeld: ${fouten.slice(0, 5).join('; ')}`);
  }
  if (teller.tfb < rijen.length * 0.95) throw new Error(`Jaar ${jaar}: taux_global_tfb bij maar ${teller.tfb} van ${rijen.length} gemeenten`);
  if (teller.th < rijen.length * 0.95) throw new Error(`Jaar ${jaar}: taux_global_th bij maar ${teller.th} van ${rijen.length} gemeenten`);
  if (teller.teom < 5000) throw new Error(`Jaar ${jaar}: taux_plein_teom bij maar ${teller.teom} gemeenten (verwacht ruim 20.000)`);
  return { gemeenten: uit, teller, fouten };
}

/** Bouwt alle uitvoerbestanden in het geheugen. */
const titel = (t) => String(t || '').toLowerCase().replace(/(^|[\s'\-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());

export function bouw(jaren, perJaar, geo, departementen = [], nu = new Date()) {
  const nieuwste = Math.max(...jaren);
  const basis = perJaar.get(nieuwste).gemeenten;
  const postcodes = new Map(geo.map((g) => [g.code, g.codesPostaux || []]));
  const geoNaam = new Map(geo.map((g) => [g.code, g.nom]));
  const depNaam = new Map(departementen.map((d) => [d.code, d.nom]));
  const deps = new Map();
  const zoek = [];
  for (const [insee, c] of basis) {
    const reeks = {};
    for (const j of jaren) {
      const r = perJaar.get(j).gemeenten.get(insee);
      if (r) reeks[j] = r.w;
    }
    const pc = postcodes.get(insee) || [];
    const naam = geoNaam.get(insee) || titel(c.naam);
    if (!deps.has(c.dep)) deps.set(c.dep, { dep: c.dep, naam: depNaam.get(c.dep) || titel(c.libdep), gemeenten: {} });
    deps.get(c.dep).gemeenten[insee] = { n: naam, e: c.epci, p: pc, j: reeks };
    zoek.push([insee, naam, pc.join(','), c.dep]);
  }
  zoek.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const bestanden = new Map();
  for (const [dep, d] of [...deps.entries()].sort()) bestanden.set(`${dep}.json`, JSON.stringify(d));
  bestanden.set('index.json', JSON.stringify({ velden: ['insee', 'naam', 'postcodes', 'dep'], gemeenten: zoek }));
  const sha = createHash('sha256');
  for (const [n, t] of bestanden) sha.update(n).update(t);
  const meta = {
    bron: 'DGFiP, Fiscalité locale des particuliers',
    bron_url: BRON_PAGINA,
    licentie: LICENTIE,
    nieuwste_jaar: nieuwste,
    jaren: [...jaren].sort(),
    velden: VELDEN,
    eenheid: 'procent',
    aantal_gemeenten: basis.size,
    aantal_per_jaar: Object.fromEntries([...jaren].sort().map((j) => [j, perJaar.get(j).gemeenten.size])),
    aantal_met_teom: perJaar.get(nieuwste).teller.teom,
    aantal_met_opslag: perJaar.get(nieuwste).teller.majoOui,
    aantal_departementen: deps.size,
    postcodes_bron: 'geo.api.gouv.fr (alleen bij het ophalen)',
    opgehaald_op: nu.toISOString().slice(0, 10),
    sha256: sha.digest('hex'),
  };
  bestanden.set('meta.json', JSON.stringify(meta, null, 2) + '\n');
  return { bestanden, meta };
}

/** Schrijft in een tijdelijke map en verwisselt pas aan het eind. */
export function schrijf(bestanden, uitMap) {
  const tmp = uitMap + '.nieuw';
  if (existsSync(tmp)) rmSync(tmp, { recursive: true });
  mkdirSync(tmp, { recursive: true });
  for (const [n, t] of bestanden) writeFileSync(join(tmp, n), t);
  const oud = uitMap + '.oud';
  if (existsSync(oud)) rmSync(oud, { recursive: true });
  if (existsSync(uitMap)) renameSync(uitMap, oud);
  renameSync(tmp, uitMap);
  if (existsSync(oud)) rmSync(oud, { recursive: true });
}

export async function main(argv) {
  const arg = (naam, std) => { const i = argv.indexOf('--' + naam); return i >= 0 ? argv[i + 1] : std; };
  const aantal = Number(arg('jaren', 5));
  const uitMap = resolve(arg('uit', join(dirname(fileURLToPath(import.meta.url)), '..', 'tarieven')));
  const invoer = arg('invoer', null);
  const tot = arg('tot', null) ? Number(arg('tot')) : invoer ? null : await nieuwsteJaar();
  let jaren;
  if (invoer) {
    jaren = readdirSync(invoer).map((f) => /^jaar-(\d{4})\.json$/.exec(f)).filter(Boolean).map((m) => Number(m[1])).sort().slice(-aantal);
  } else {
    jaren = Array.from({ length: aantal }, (_, i) => tot - i).sort();
  }
  console.log('Jaren:', jaren.join(', '));
  const perJaar = new Map();
  for (const j of jaren) {
    const rijen = invoer ? JSON.parse(readFileSync(join(invoer, `jaar-${j}.json`), 'utf8')) : await haalJaarOp(j);
    const nieuwste = j === Math.max(...jaren);
    const v = verwerkJaar(rijen, j, { min: nieuwste ? MIN_GEMEENTEN_NIEUWSTE : MIN_GEMEENTEN_OUDER });
    console.log(`${j}: ${v.gemeenten.size} gemeenten, ${v.teller.teom} met TEOM, ${v.teller.majoOui} met opslag, ${v.fouten.length} opmerkingen`);
    perJaar.set(j, v);
  }
  const geo = invoer ? JSON.parse(readFileSync(join(invoer, 'geo.json'), 'utf8')) : await haalGeoOp();
  if (!Array.isArray(geo) || geo.length < 34000) throw new Error(`geo.api.gouv.fr gaf ${geo && geo.length} gemeenten, minder dan 34.000`);
  const departementen = invoer ? JSON.parse(readFileSync(join(invoer, 'departementen.json'), 'utf8')) : await haalDepartementenOp();
  const { bestanden, meta } = bouw(jaren, perJaar, geo, departementen);
  const metPostcode = [...JSON.parse(bestanden.get('index.json')).gemeenten].filter((g) => g[2]).length;
  if (metPostcode < meta.aantal_gemeenten * 0.95) throw new Error(`Maar ${metPostcode} van ${meta.aantal_gemeenten} gemeenten hebben een postcode`);
  schrijf(bestanden, uitMap);
  console.log(`Geschreven: ${bestanden.size} bestanden in ${uitMap} (nieuwste jaar ${meta.nieuwste_jaar}, ${meta.aantal_gemeenten} gemeenten)`);
  return meta;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { console.error('::error::' + e.message); process.exit(1); });
}
