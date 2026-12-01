import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bereken, grondslagen, vergelijk, verschilTussenJaren } from '../kern.js';
import { leesGetal, zoekGemeenten, suggesties, gemeentenMetPostcode, kommaAlsDuizendtal } from '../zoek.js';

let n = 0;
const t = (naam, f) => { f(); n++; console.log('ok  ' + naam); };
const dep64 = JSON.parse(readFileSync(new URL('../tarieven/64.json', import.meta.url)));
const esp = dep64.gemeenten['64213'];
const w = esp.j['2025'];
const tarief = { tfb: w[0], tfnb: w[1], teom: w[2], th: w[3], th_gemeente: w[4], majoratie: w[5] };

t('Espelette 2025, tweede woning, rc 2.000: 563 + 214 + 815 + 195 = 1.787', () => {
  const r = bereken({ rc: 2000, vl: null, situatie: 'tweede', factor: 0.5, tarief });
  const per = Object.fromEntries(r.lijnen.map((l) => [l.id, l.bedrag]));
  assert.deepEqual(per, { tf: 563, teom: 214, th: 815, majoratie: 195 });
  assert.equal(r.totaal, 1787);
  assert.equal(r.frais.geteld, false);
});
t('hoofdverblijf: geen taxe d\'habitation, geen opslag', () => {
  const r = bereken({ rc: 2000, vl: null, situatie: 'hoofdverblijf', tarief });
  assert.equal(r.totaal, 563 + 214);
  assert.equal(r.lijnen.find((l) => l.id === 'th').status, 'hoofdverblijf');
});
t('leeg: geen bedrag voor taxe d\'habitation', () => {
  const r = bereken({ rc: 2000, vl: null, situatie: 'leeg', tarief });
  assert.equal(r.totaal, 777);
});
t('alleen valeur locative: rc volgt uit de factor van Peil', () => {
  const g = grondslagen({ rc: null, vl: 4000, factor: 0.5 });
  assert.deepEqual(g, { rc: 2000, vl: 4000, afgeleid: 'rc' });
  assert.equal(bereken({ rc: null, vl: 4000, situatie: 'tweede', factor: 0.5, tarief }).totaal, 1787);
});
t('zonder factor uit Peil wordt niets afgeleid', () => {
  assert.deepEqual(grondslagen({ rc: null, vl: 4000 }), { rc: null, vl: 4000, afgeleid: null });
  assert.deepEqual(grondslagen({ rc: 2000, vl: null }), { rc: 2000, vl: null, afgeleid: null });
  const r = bereken({ rc: 2000, vl: null, situatie: 'tweede', tarief });
  assert.equal(r.lijnen.find((l) => l.id === 'th').status, 'niet_geteld');
});
t('beide ingevuld: elk afzonderlijk gebruikt', () => {
  const r = bereken({ rc: 2000, vl: 4400, situatie: 'tweede', tarief });
  assert.equal(r.lijnen.find((l) => l.id === 'th').grondslag, 4400);
});
t('geen TEOM-tarief: regel niet geteld, rest wel', () => {
  const r = bereken({ rc: 2000, vl: null, situatie: 'hoofdverblijf', tarief: { ...tarief, teom: null } });
  assert.equal(r.lijnen.find((l) => l.id === 'teom').status, 'niet_geteld');
  assert.equal(r.totaal, 563);
  assert.equal(r.onvolledig, true);
});
t('gemeente zonder opslag: geen majoratieregel in het totaal', () => {
  const r = bereken({ rc: 2000, vl: null, situatie: 'tweede', factor: 0.5, tarief: { ...tarief, majoratie: null } });
  assert.equal(r.totaal, 563 + 214 + 815);
});
t('beheerskosten komen uit het argument, niet uit de code', () => {
  const r = bereken({ rc: 2000, vl: null, situatie: 'tweede', factor: 0.5, tarief, frais: { tf: 0.1, teom: 0, th: 0 } });
  assert.equal(r.frais.bedrag, 56); // een tiende van 563, afgerond
  assert.equal(r.totaal, 1787 + 56);
  assert.equal(r.frais.geteld, true);
});
t('verschil met vorig jaar: 2024 naar 2025 is 6 euro erbij (th 20,23 naar 20,38 op 4.000)', () => {
  const o = esp.j['2024'];
  const d = verschilTussenJaren({ rc: 2000, vl: null, situatie: 'tweede', factor: 0.5 }, { tfb: o[0], tfnb: o[1], teom: o[2], th: o[3], th_gemeente: o[4], majoratie: o[5] }, tarief);
  assert.equal(d.verschil, 6);
});
t('vergelijking met aanslag', () => {
  const r = bereken({ rc: 2000, vl: null, situatie: 'tweede', factor: 0.5, tarief });
  assert.equal(vergelijk(r, 1788).uitkomst, 'gelijk');
  const v = vergelijk(r, 2300);
  assert.equal(v.uitkomst, 'hoger'); assert.ok(v.briefhulp); assert.equal(v.oorzaken[0], 'jaar');
  assert.equal(vergelijk(r, null), null);
});
t('getallen lezen', () => {
  assert.equal(leesGetal('2.000'), 2000); assert.equal(leesGetal('€ 2 000'), 2000); assert.equal(leesGetal('2000,50'), 2000.5);
  assert.equal(leesGetal(''), null); assert.ok(Number.isNaN(leesGetal('abc')));
});
t('zoeken op postcode en naam, met accenten', () => {
  const idx = JSON.parse(readFileSync(new URL('../tarieven/index.json', import.meta.url))).gemeenten;
  assert.ok(zoekGemeenten(idx, '64250').some((g) => g[1] === 'Espelette'));
  assert.equal(zoekGemeenten(idx, 'espelette')[0][0], '64213');
  assert.ok(zoekGemeenten(idx, 'Espès').some((g) => g[0] === '64214'));
  assert.deepEqual(zoekGemeenten(idx, 'zzzzqq'), []);
});
t('geen percentage, factor of Peil-waarde in de rekenkern of de lezer', () => {
  for (const f of ['../kern.js', '../peil-lezer.js']) {
    const s = readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!/\d+(?:[.,]\d+)?\s*%/.test(s), f + ' bevat een percentage');
    // De factor tussen revenu cadastral en valeur locative (nu 50 procent) komt uit Peil: geen "maal 2", "gedeeld door 2" of 0.5 in de code.
    assert.ok(!/[*/]\s*2(?![\d.])/.test(s), f + ' rekent met een vaste factor 2');
    assert.ok(!/(?<![\d.])0?\.5(?![\d])/.test(s), f + ' bevat 0.5');
    assert.ok(!/(?<![\w.])50(?![\w.])/.test(s), f + ' bevat 50');
    assert.ok(!/(?<![\d.])0?\.0[38](?!\d)/.test(s), f + ' bevat een frais-fractie');
  }
});
t('suggesties: één letter fout geeft nog een gemeente', () => {
  const idx = JSON.parse(readFileSync(new URL('../tarieven/index.json', import.meta.url))).gemeenten;
  for (const fout of ['Espelete', 'Esplette', 'Epselette', 'Espelettee', 'Espelatte']) {
    assert.equal(zoekGemeenten(idx, fout).length === 0 ? suggesties(idx, fout)[0][1] : 'Espelette', 'Espelette', fout);
  }
  assert.deepEqual(suggesties(idx, 'zzzzqq'), []);
  assert.deepEqual(suggesties(idx, 'ab'), []);
});
t('postcode: echte treffers eerst, alfabetisch; meerdere gemeenten blijven zichtbaar', () => {
  const idx = JSON.parse(readFileSync(new URL('../tarieven/index.json', import.meta.url))).gemeenten;
  const m = gemeentenMetPostcode(idx, '64250').map((g) => g[1]);
  assert.ok(m.length > 1 && m.includes('Espelette') && m.includes('Ainhoa'));
  assert.deepEqual(m, [...m].sort((a, b) => a.localeCompare(b, 'fr')));
  const z = zoekGemeenten(idx, '64250', 30).map((g) => g[1]);
  assert.deepEqual(z.slice(0, m.length), m);
  assert.deepEqual(gemeentenMetPostcode(idx, '6425'), []);
});
t('1,500 als mogelijk duizendtal', () => {
  assert.equal(kommaAlsDuizendtal('1,500'), 1500); assert.equal(kommaAlsDuizendtal('€ 12,345'), 12345);
  assert.equal(kommaAlsDuizendtal('1,5'), null); assert.equal(kommaAlsDuizendtal('1.500'), null); assert.equal(kommaAlsDuizendtal('2000,50'), null);
  assert.ok(bereken({ rc: leesGetal('1,500'), vl: null, situatie: 'tweede', factor: 0.5, tarief }).totaal < 10);
});
t('vergelijking: bezwaar en groot verschil alleen bij een hogere aanslag; lager wijst op vrijstelling', () => {
  const r = bereken({ rc: 2000, vl: null, situatie: 'tweede', factor: 0.5, tarief });
  const laag = vergelijk(r, 1200);
  assert.equal(laag.uitkomst, 'lager'); assert.equal(laag.briefhulp, false); assert.equal(laag.oorzaken[0], 'vrijstelling');
  assert.ok(!laag.oorzaken.includes('beheerskosten'));
  assert.equal(vergelijk(r, 2600).briefhulp, true);
});
console.log(`${n} tests geslaagd`);
