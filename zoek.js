/* Zoeken van gemeenten en lezen van ingetypte getallen. Zuivere functies, geen DOM. */

export function normaal(t) {
  return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[-'’_.,]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Zoekt in de lijst [insee, naam, postcodes (komma), dep].
 * Cijfers: postcode (of INSEE-code) begint met de invoer. Anders: de naam begint met de invoer
 * (hele naam eerst, daarna begin van een woord, daarna ergens in de naam).
 */
export function zoekGemeenten(lijst, invoer, max = 8) {
  const q = normaal(invoer);
  if (q.length < 2) return [];
  const cijfers = /^\d+$/.test(q.replace(/\s/g, ''));
  const treffers = [];
  if (cijfers) {
    const c = q.replace(/\s/g, '');
    if (c.length < 2) return [];
    for (const g of lijst) {
      const pcs = g[2] ? g[2].split(',') : [];
      // Echte postcodetreffers eerst, dan een INSEE-code die toevallig zo heet, dan het begin van een code.
      const pcExact = pcs.includes(c);
      const inseeExact = g[0] === c;
      const begin = pcExact || inseeExact || g[0].startsWith(c) || pcs.some((p) => p.startsWith(c));
      if (begin) treffers.push({ g, score: pcExact ? 0 : inseeExact ? 1 : 2 });
    }
  } else {
    for (const g of lijst) {
      const n = normaal(g[1]);
      let score = -1;
      if (n === q) score = 0;
      else if (n.startsWith(q)) score = 1;
      else if (n.split(' ').some((w) => w.startsWith(q.split(' ')[0])) && n.includes(q)) score = 2;
      else if (n.includes(q)) score = 3;
      if (score >= 0) treffers.push({ g, score });
    }
  }
  if (cijfers) {
    // Postcode of INSEE-code: echte treffers eerst, daarna beginnende treffers, elk alfabetisch.
    treffers.sort((a, b) => a.score - b.score || a.g[1].localeCompare(b.g[1], 'fr') || (a.g[0] < b.g[0] ? -1 : 1));
  } else {
    treffers.sort((a, b) => a.score - b.score || a.g[1].length - b.g[1].length || (a.g[0] < b.g[0] ? -1 : 1));
  }
  return treffers.slice(0, max).map((t) => t.g);
}

/** Leest "2.000", "2 000", "2000,50", "€ 2.000" als getal; geeft null als er niets bruikbaars staat. */
export function leesGetal(tekst) {
  if (tekst === null || tekst === undefined) return null;
  let t = String(tekst).replace(/[€\s ]/g, '');
  if (!t) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d+,\d+$/.test(t)) t = t.replace(',', '.');
  else if (/^\d+\.\d{1,2}$/.test(t)) { /* 2000.50: punt als decimaalteken */ }
  else t = t.replace(/[.,]/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return NaN;
  return Number(t);
}

export function formatGetal(n) {
  return n === null || n === undefined || !Number.isFinite(n) ? '' : new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2 }).format(n);
}

/** Alle gemeenten waarvan een postcode precies deze is, alfabetisch. */
export function gemeentenMetPostcode(lijst, postcode) {
  const pc = String(postcode || '').replace(/\s/g, '');
  if (!/^\d{5}$/.test(pc)) return [];
  return lijst.filter((g) => g[2] && g[2].split(',').includes(pc)).sort((a, b) => a[1].localeCompare(b[1], 'fr') || (a[0] < b[0] ? -1 : 1));
}

/** Afstand tussen twee woorden: een letter erbij, eraf, anders of twee verwisseld telt als 1 (gestopt boven `max`). */
export function afstand(a, b, max = 1) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const m = a.length, n = b.length;
  let vorige2 = null;
  let vorige = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const huidig = [i];
    let min = i;
    for (let j = 1; j <= n; j++) {
      const kost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(vorige[j] + 1, huidig[j - 1] + 1, vorige[j - 1] + kost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, vorige2[j - 2] + 1);
      huidig[j] = d;
      if (d < min) min = d;
    }
    if (min > max) return max + 1;
    vorige2 = vorige; vorige = huidig;
  }
  return vorige[n];
}

/** Bij nul treffers: gemeenten die één letter van de invoer afwijken ("Espelete" geeft Espelette). Hooguit 3. */
export function suggesties(lijst, invoer, max = 3) {
  const q = normaal(invoer);
  if (q.length < 4 || /\d/.test(q)) return [];
  const uit = [];
  for (const g of lijst) {
    const n = normaal(g[1]);
    const d = afstand(q, n, 1);
    if (d <= 1) uit.push({ g, d });
  }
  uit.sort((a, b) => a.d - b.d || a.g[1].localeCompare(b.g[1], 'fr'));
  return uit.slice(0, max).map((x) => x.g);
}

/**
 * "1,500" leest leesGetal als 1,5. Heeft de tekst precies drie cijfers na de komma, dan kan er 1.500
 * bedoeld zijn: geef dat getal terug (anders null). De schil gebruikt dit alleen als de uitkomst
 * onder de tien euro blijft.
 */
export function kommaAlsDuizendtal(tekst) {
  const t = String(tekst ?? '').replace(/[€\s\u00a0]/g, '');
  const m = /^(\d{1,3}),(\d{3})$/.exec(t);
  return m ? Number(m[1] + m[2]) : null;
}
