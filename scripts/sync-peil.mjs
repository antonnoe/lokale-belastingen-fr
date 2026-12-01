// Synchroniseert peil/waarden.json met het Peil-register (parameterregister NL-FR).
//
// peil/waarden.json is de in de repo opgenomen kopie van de waarden en regels die deze tool
// gebruikt. De tool leest alleen deze kopie; er is geen runtime-afhankelijkheid van Peil.
// Zelfde werkwijze als antonnoe/cafeclaude (scripts/sync-peil-feiten.mjs).
//
// Gebruik: node scripts/sync-peil.mjs <pad naar peil-nl-fr/data>   (de map met register.json, of register.json zelf)
// Draaien na elke nieuwe Peil-versie en bij de ijkmomenten half april en half december.
// Daarna: npm test.
//
// Selectie: de vaste id's hieronder, plus alles waarvan gebruikt_in de repo
// "lokale-belastingen-fr" noemt. Parameters met een andere status dan "vastgesteld" worden
// wel overgenomen met hun status, zodat de tool kan zeggen dat ze nog niet vaststaan.
// Interne velden (opmerkingen_intern, verificaties, gebruikt_in van andere repo's) gaan niet mee.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = 'lokale-belastingen-fr';
export const PARAMETERS = [
  'p.fr.tf.taxe_fonciere',
  'p.fr.th.taxe_habitation_residence_secondaire',
  'p.fr.tf.revalorisation_valeurs_locatives',
  'p.fr.lpf.bezwaartermijn',
  'p.fr.lokaal.frais_de_gestion',
  'p.fr.lokaal.tarieven_gemeenten',
];
export const REKENREGELS = [
  'r.fr.tf.berekening',
  'r.fr.teom.berekening',
  'r.fr.th.residence_secondaire_berekening',
  'r.fr.th.majoration',
];
export const DUIDINGSREGELS = ['d.fr.th.residence_secondaire'];

const NIET_MEE = new Set(['opmerkingen_intern', 'verificaties', 'verificatie_door', 'wettelijke_grondslag', 'gebruikt_in']);
const schoon = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !NIET_MEE.has(k)));
const eigen = (o) => (o.gebruikt_in || []).some((g) => g.repo === REPO);

const arg = process.argv[2];
// Accepteert de map met register.json (npm run sync-peil) of het pad naar register.json zelf (signaalroute van Peil).
const dir = arg && arg.endsWith('.json') ? dirname(arg) : arg;
if (!dir) { console.error('Gebruik: node scripts/sync-peil.mjs <peil-nl-fr/data>'); process.exit(1); }
const lees = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const reg = lees('register.json');
// Een tijdelijke kopie van de signaalroute (droge simulatie) bevat alleen register.json: de regels uit de
// bestaande kopie blijven dan staan, in plaats van dat het script faalt.
const bestaand = (() => { try { return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'peil', 'waarden.json'), 'utf8')); } catch { return {}; } })();
const probeer = (f) => { try { return lees(f); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const rek = probeer('rekenregels.json');
const dui = probeer('duidingsregels.json');

const parameters = reg.parameters.filter((p) => PARAMETERS.includes(p.id) || eigen(p)).map((p) => ({
  id: p.id, naam: p.naam_nl, naam_fr: p.naam_fr, waarde: p.waarde, waarde_weergave: p.waarde_weergave, eenheid: p.eenheid,
  geldig_jaar: p.geldig_jaar ?? null, status: p.status, bron_url: p.bron_url ?? null, bron_kenmerk: p.bron_kenmerk ?? null,
  verificatiedatum: p.verificatiedatum ?? null, aangekondigde_wijziging: p.aangekondigde_wijziging ?? null,
  testvoorbeelden: p.testvoorbeelden ?? null,
})).sort((a, b) => a.id.localeCompare(b.id));
const rekenregels = !rek ? (bestaand.rekenregels || []) : rek.rekenregels.filter((r) => REKENREGELS.includes(r.id) || eigen(r)).map((r) => ({
  id: r.id, naam: r.naam_nl, naam_fr: r.naam_fr, status: r.status, omschrijving: r.omschrijving,
  gebruikt_parameters: r.gebruikt_parameters ?? [], gebruikt_rekenregels: r.gebruikt_rekenregels ?? [], volgorde: r.volgorde ?? null,
  bron_url: r.bron_url ?? null, bron_kenmerk: r.bron_kenmerk ?? null, verificatiedatum: r.verificatiedatum ?? null,
  testvoorbeelden: r.testvoorbeelden ?? [], uitzonderingen: r.uitzonderingen ?? [],
})).sort((a, b) => a.id.localeCompare(b.id));
const duidingsregels = !dui ? (bestaand.duidingsregels || []) : dui.duidingsregels.filter((d) => DUIDINGSREGELS.includes(d.id) || eigen(d)).map((d) => ({
  id: d.id, naam: d.naam_nl, status: d.status, vraag: d.vraag ?? null, uitkomsten: d.uitkomsten ?? [], omschrijving: d.omschrijving ?? null,
  bron_url: d.bron_url ?? null, bron_kenmerk: d.bron_kenmerk ?? null, verificatiedatum: d.verificatiedatum ?? null,
  uitzonderingen: d.uitzonderingen ?? [],
})).sort((a, b) => a.id.localeCompare(b.id));

const uit = {
  peilVersie: reg.meta.versie,
  stand: reg.meta.peildatum,
  toelichting: 'Kopie van de waarden en regels uit Peil, het parameterregister van Communities Abroad, voor zover deze tool ze gebruikt. Bijwerken met scripts/sync-peil.mjs; test/peil.test.mjs bewaakt dat de tool ermee overeenkomt.',
  parameters, rekenregels, duidingsregels,
};
const dest = join(dirname(fileURLToPath(import.meta.url)), '..', 'peil', 'waarden.json');
writeFileSync(dest, JSON.stringify(uit, null, 2) + '\n');
console.log(`peil/waarden.json: ${parameters.length} parameters, ${rekenregels.length} rekenregels, ${duidingsregels.length} duidingsregels (Peil ${uit.peilVersie}, stand ${uit.stand})`);
const mist = [...PARAMETERS.filter((i) => !parameters.some((p) => p.id === i)), ...REKENREGELS.filter((i) => !rekenregels.some((p) => p.id === i)), ...DUIDINGSREGELS.filter((i) => !duidingsregels.some((p) => p.id === i))];
if (mist.length) console.log('Nog niet in Peil (overgeslagen):', mist.join(', '));
const nietVast = [...parameters, ...rekenregels, ...duidingsregels].filter((x) => x.status !== 'vastgesteld');
if (nietVast.length) console.log('Niet vastgesteld (wel overgenomen met status):', nietVast.map((x) => `${x.id} (${x.status})`).join(', '));
