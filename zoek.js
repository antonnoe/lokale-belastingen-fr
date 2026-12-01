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
      const exact = pcs.includes(c) || g[0] === c;
      const begin = exact || g[0].startsWith(c) || pcs.some((p) => p.startsWith(c));
      if (begin) treffers.push({ g, score: exact ? 0 : 1 });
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
  treffers.sort((a, b) => a.score - b.score || a.g[1].length - b.g[1].length || (a.g[0] < b.g[0] ? -1 : 1));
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
