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

// Testvoorbeelden van de Peil-rekenregels: elke regel die een testvoorbeeld met invoer_data en verwachte_data heeft, wordt nagerekend.
const sleutel = { tf: ['taxe_fonciere', 'tf'], teom: ['teom'], th: ['taxe_habitation', 'th'], majoratie: ['majoration', 'majoratie', 'opslag'] };
let gedraaid = 0;
for (const r of w.rekenregels) {
  for (const v of r.testvoorbeelden || []) {
    if (!v.invoer_data || !v.verwachte_data) continue;
    const d = v.invoer_data;
    const rc = d.revenu_cadastral ?? d.rc ?? d.base ?? null;
    const vl = d.valeur_locative ?? d.vl ?? null;
    if (rc === null && vl === null) continue;
    const tarief = { tfb: d.taux_tfb ?? d.tarief_tf ?? null, teom: d.taux_teom ?? d.tarief_teom ?? null, th: d.taux_th ?? d.tarief_th ?? null, th_gemeente: d.taux_th_gemeente ?? d.tarief_th_gemeente ?? null, majoratie: d.majoration_pct ?? d.opslag_pct ?? null };
    const res = bereken({ rc, vl, situatie: d.situatie === 'hoofdverblijf' ? 'hoofdverblijf' : 'tweede', tarief });
    for (const l of res.lijnen) for (const k of sleutel[l.id] || []) {
      const verwacht = Object.entries(v.verwachte_data).find(([sl]) => sl.includes(k));
      if (verwacht && l.status === 'berekend' && typeof verwacht[1] === 'number') { assert.equal(l.bedrag, Math.round(verwacht[1]), `${r.id}: ${l.id}`); gedraaid++; }
    }
  }
}
console.log(`Peil-testvoorbeelden nagerekend: ${gedraaid}`);
console.log(`${n} tests geslaagd`);
