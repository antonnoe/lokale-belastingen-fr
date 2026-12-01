import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { verwerkJaar, BRONVELDEN } from '../scripts/haal-tarieven-op.mjs';

let n = 0;
const t = (naam, f) => { f(); n++; console.log('ok  ' + naam); };
const lees = (f) => JSON.parse(readFileSync(new URL('../tarieven/' + f, import.meta.url)));
const meta = lees('meta.json');

t('meta: nieuwste jaar, vijf jaren, licentie', () => {
  assert.equal(meta.nieuwste_jaar, Math.max(...meta.jaren)); assert.equal(meta.jaren.length, 5);
  assert.match(meta.licentie, /Licence Ouverte 2\.0/); assert.ok(meta.aantal_gemeenten >= 34000);
});
t('index en departementsbestanden komen overeen', () => {
  const idx = lees('index.json').gemeenten;
  assert.equal(idx.length, meta.aantal_gemeenten);
  const bestanden = readdirSync(new URL('../tarieven/', import.meta.url)).filter((f) => /^\w+\.json$/.test(f) && !['index.json', 'meta.json'].includes(f));
  assert.equal(bestanden.length, meta.aantal_departementen);
  let som = 0; for (const f of bestanden) som += Object.keys(lees(f).gemeenten).length;
  assert.equal(som, meta.aantal_gemeenten);
});
t('bekende gemeente: Espelette 2025 volgens de bron', () => {
  const e = lees('64.json').gemeenten['64213'].j['2025'];
  assert.deepEqual(e, [28.15, 62.58, 10.7, 20.38, 8.11, 60]);
});
t('alle tarieven in 2025 zijn getallen of null, binnen grenzen', () => {
  for (const f of readdirSync(new URL('../tarieven/', import.meta.url))) {
    if (!/^[0-9AB]{2,3}\.json$/.test(f)) continue;
    for (const [k, c] of Object.entries(lees(f).gemeenten)) {
      assert.match(k, /^[0-9AB]{5}$/);
      for (const v of c.j['2025'].slice(0, 5)) assert.ok(v === null || (typeof v === 'number' && v >= 0 && v <= 1500), k);
      const m = c.j['2025'][5]; assert.ok(m === null || (m >= 5 && m <= 60), k);
    }
  }
});
t('ophaalscript weigert een bestand met ontbrekend veld of te weinig gemeenten', () => {
  const rij = Object.fromEntries(BRONVELDEN.map((v) => [v, null])); Object.assign(rij, { exercice: '2025', insee_com: '64213', dep: '64' });
  assert.throws(() => verwerkJaar([rij], 2025, { min: 34000 }), /minder dan/);
  const zonder = { ...rij }; delete zonder.taux_global_th;
  assert.throws(() => verwerkJaar([zonder], 2025, { min: 1 }), /ontbreekt/);
});
t('de tool leest nooit live een externe bron voor tarieven', () => {
  const s = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.ok(!/data\.economie\.gouv\.fr\/api|geo\.api\.gouv\.fr/.test(s));
});
console.log(`${n} tests geslaagd`);
