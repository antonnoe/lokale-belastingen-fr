import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leesPeil } from '../peil-lezer.js';
import { bereken } from '../kern.js';

const w = JSON.parse(readFileSync(new URL('../peil/waarden.json', import.meta.url)));
const p = leesPeil(w);
let n = 0; const t = (naam, f) => { f(); n++; console.log('ok  ' + naam); };

t('Peil-kopie heeft versie en stand', () => { assert.ok(w.peilVersie && /^\d{4}-\d{2}-\d{2}$/.test(w.stand)); });
t('herwaardering komt uit Peil', () => { assert.equal(typeof p.herwaardering.coefficient, 'number'); });
t('bezwaartermijn komt uit Peil', () => { assert.ok(p.bezwaar && p.bezwaar.weergave); });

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
