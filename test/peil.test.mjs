import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leesPeil } from '../peil-lezer.js';
import { bereken } from '../kern.js';

const w = JSON.parse(readFileSync(new URL('../peil/waarden.json', import.meta.url)));
const p = leesPeil(w);
let n = 0; const t = (naam, f) => { f(); n++; console.log('ok  ' + naam); };

t('Peil-kopie heeft versie en stand', () => { assert.ok(w.peilVersie && /^\d{4}-\d{2}-\d{2}$/.test(w.stand)); });
t('herwaardering komt uit Peil', () => { assert.equal(typeof p.herwaardering.coefficient, 'number'); });
t('bezwaartermijn komt uit Peil, alleen voor de lokale belastingen', () => {
  assert.ok(p.bezwaar && p.bezwaar.weergave);
  assert.ok(!/inkomsten/i.test(p.bezwaar.weergave), p.bezwaar.weergave);
});
t('frais de gestion komt uit Peil in de echte vorm (fracties), met de sleutels van de waarde', () => {
  const par = w.parameters.find((x) => x.id === 'p.fr.lokaal.frais_de_gestion');
  assert.equal(par.status, 'vastgesteld');
  assert.ok(p.frais, 'frais niet gelezen');
  assert.equal(p.frais.tf, par.waarde.taxe_fonciere_bati);
  assert.equal(p.frais.teom, par.waarde.teom);
  assert.equal(p.frais.th, par.waarde.taxe_habitation_residences_secondaires);
  for (const v of Object.values(p.frais)) assert.ok(v > 0 && v < 1, 'geen fractie: ' + v);
});
t('de factor tussen revenu cadastral en valeur locative komt uit Peil', () => {
  assert.equal(typeof p.factor, 'number');
  assert.ok(p.factor > 0 && p.factor < 1);
  assert.equal(p.factor, Number(/(\d+)\s*%/.exec(w.parameters.find((x) => x.id === 'p.fr.tf.taxe_fonciere').waarde.grondslag)[1]) / 100);
});
const dep = (d) => JSON.parse(readFileSync(new URL(`../tarieven/${d}.json`, import.meta.url)));
const metPeil = (c, situatie = 'tweede') => { const x = c.j['2025']; return bereken({ rc: 2000, vl: null, situatie, factor: p.factor, frais: p.frais, tarief: { tfb: x[0], tfnb: x[1], teom: x[2], th: x[3], th_gemeente: x[4], majoratie: x[5] } }); };
t('Espelette 64213, rc 2.000, tweede woning: frais 64, totaal 1.851', () => {
  const r = metPeil(dep('64').gemeenten['64213']);
  assert.equal(r.subtotaal, 1787);
  assert.deepEqual(r.frais.delen.map((d) => [d.id, d.bedrag]), [['tf', 17], ['teom', 17], ['th', 24], ['majoratie', 6]]);
  assert.equal(r.frais.bedrag, 64); assert.equal(r.totaal, 1851); assert.equal(r.frais.geteld, true);
});
t('Les Houches 74143, rc 2.000, tweede woning: cotisaties als in de Peil-testvoorbeelden, frais 70, totaal 2.136', () => {
  const r = metPeil(dep('74').gemeenten['74143']);
  const per = Object.fromEntries(r.lijnen.map((l) => [l.id, l.bedrag]));
  assert.deepEqual(per, { tf: 624, teom: 164, th: 910, majoratie: 368 }); // 624 (op het totaal afgerond), 164, 910 en 368 volgens de Peil-voorbeelden
  assert.equal(r.frais.bedrag, 70); assert.equal(r.totaal, 2136);
  // Peil, vóór afronding: frais 18,7236 + 13,12 + 38,3304 = 70,17
  assert.ok(Math.abs(r.frais.bedrag - 70.1740) < 0.5);
});
t('frais over de majoration: de opslag draagt de fractie van de taxe d\'habitation', () => {
  const r = metPeil(dep('64').gemeenten['64213']);
  const m = r.frais.delen.find((d) => d.id === 'majoratie');
  assert.equal(m.fractie, p.frais.th);
});
t('geen "nog niet vastgesteld" meer in de schil', () => {
  for (const f of ['../app.js', '../index.html']) assert.ok(!/nog niet vastgesteld/i.test(readFileSync(new URL(f, import.meta.url), 'utf8')), f);
});

// Testvoorbeelden van de vastgestelde Peil-rekenregels: elk voorbeeld met invoer_data en verwachte_data wordt nagerekend
// met de echte sleutels van Peil (fracties, geen procenten). De kern rekent in procenten uit het DGFiP-bestand, dus x100.
const pct = (f) => Math.round(f * 1e6) / 1e4;
const voorbeeld = (id, nr = 0) => w.rekenregels.find((r) => r.id === id).testvoorbeelden[nr];
const som = (d, sleutels) => sleutels.reduce((s2, k) => s2 + (d[k] || 0), 0);
let gedraaid = 0;
t('alle vier de rekenregels zijn vastgesteld en hebben een testvoorbeeld met data', () => {
  for (const id of ['r.fr.tf.berekening', 'r.fr.teom.berekening', 'r.fr.th.residence_secondaire_berekening', 'r.fr.th.majoration']) {
    assert.equal(w.rekenregels.find((r) => r.id === id).status, 'vastgesteld', id);
    assert.ok(w.rekenregels.find((r) => r.id === id).testvoorbeelden.some((v) => v.invoer_data && v.verwachte_data), id);
  }
  assert.equal(p.alleRegelsVast, true);
});
t('r.fr.tf.berekening: cotisatie 624 (op het totaal afgerond), frais 19 (18,72 afgerond)', () => {
  const v = voorbeeld('r.fr.tf.berekening'), d = v.invoer_data, x = v.verwachte_data;
  const tf = pct(som(d, ['tarief_gemeente', 'tarief_intercommunalite', 'tarief_gemapi', 'tarief_syndicaten', 'tarief_tse', 'tarief_tasa']));
  assert.equal(Math.round(tf * 1e4) / 1e6, x.tarief_totaal);
  const r = bereken({ rc: d.revenu_cadastral, vl: null, situatie: 'hoofdverblijf', factor: p.factor, frais: p.frais, tarief: { tfb: tf, teom: null, th: null, th_gemeente: null, majoratie: null } });
  assert.equal(r.lijnen.find((l) => l.id === 'tf').bedrag, x.cotisatie_totaal_afgerond);
  assert.equal(r.frais.delen[0].bedrag, Math.round(x.frais_de_gestion_voor_afronding));
  gedraaid += 2;
});
t('r.fr.teom.berekening: cotisatie 164, frais 13 (13,12 afgerond)', () => {
  const v = voorbeeld('r.fr.teom.berekening'), d = v.invoer_data, x = v.verwachte_data;
  const r = bereken({ rc: d.revenu_cadastral, vl: null, situatie: 'leeg', factor: p.factor, frais: p.frais, tarief: { tfb: null, teom: pct(d.tarief_teom), th: null, th_gemeente: null, majoratie: null } });
  const o = r.lijnen.find((l) => l.id === 'teom');
  assert.equal(o.bedrag, x.cotisatie);
  assert.equal(r.frais.delen.find((f) => f.id === 'teom').bedrag, Math.round(x.frais_de_gestion_voor_afronding));
  gedraaid += 2;
});
t('r.fr.th.majoration: de drie voorbeelden (plafond en bedrag)', () => {
  const [a, b, c] = [0, 1, 2].map((i) => voorbeeld('r.fr.th.majoration', i));
  // plafond: toegepast percentage = min(gestemd, (plafond min gemeente) / gemeente); de kern leest het gestemde percentage uit het DGFiP-bestand, het plafond is geen onderdeel van de kern
  for (const v of [a, b]) { const d = v.invoer_data; assert.ok(Math.abs(Math.min(d.gestemd_percentage, (d.plafondtarief - d.tarief_gemeente) / d.tarief_gemeente) - v.verwachte_data.toegepast_percentage) < 0.0006); gedraaid++; }
  const d = c.invoer_data;
  const r = bereken({ rc: null, vl: d.valeur_locative, situatie: 'tweede', factor: p.factor, tarief: { tfb: null, teom: null, th: pct(d.tarief_gemeente), th_gemeente: pct(d.tarief_gemeente), majoratie: pct(d.opslagpercentage) } });
  assert.equal(r.lijnen.find((l) => l.id === 'majoratie').bedrag, c.verwachte_data.majoration); gedraaid++;
});
t('r.fr.th.residence_secondaire_berekening: cotisatie 910, majoration 368, frais 38 (38,33 afgerond)', () => {
  const v = voorbeeld('r.fr.th.residence_secondaire_berekening'), d = v.invoer_data, x = v.verwachte_data;
  const th = pct(som(d, ['tarief_gemeente', 'tarief_intercommunalite', 'tarief_gemapi', 'tarief_syndicaten', 'tarief_tse']));
  const r = bereken({ rc: null, vl: d.valeur_locative, situatie: 'tweede', factor: p.factor, frais: p.frais, tarief: { tfb: null, teom: null, th, th_gemeente: pct(d.tarief_gemeente), majoratie: pct(d.opslagpercentage) } });
  assert.equal(r.lijnen.find((l) => l.id === 'th').bedrag, x.cotisatie);
  assert.equal(r.lijnen.find((l) => l.id === 'majoratie').bedrag, x.majoration);
  // de kern rekent de frais per regel op de afgeronde bedragen (27 + 11); Peil: 38,3304 over 1.277,68 (vóór afronding)
  assert.ok(Math.abs(r.frais.bedrag - x.frais_de_gestion_voor_afronding) < 1);
  gedraaid += 3;
});
t('er zijn testvoorbeelden van Peil nagerekend', () => { assert.ok(gedraaid >= 8, String(gedraaid)); });
console.log(`Peil-testvoorbeelden nagerekend: ${gedraaid}`);
console.log(`${n} tests geslaagd`);
