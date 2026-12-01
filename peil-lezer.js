/* Leest peil/waarden.json (kopie uit Peil) en geeft de tool precies wat hij nodig heeft.
 * Alles wat Peil niet (vastgesteld) heeft, komt als null terug, zodat de tool het zichtbaar
 * weglaat in plaats van te raden. Geen enkel getal staat hier zelf. */

const vast = (x) => x && x.status === 'vastgesteld';

/* Zoekt in de waarde van p.fr.lokaal.frais_de_gestion de fractie per belasting.
 * Peil levert een fractie (0.03 is 3 procent); die wordt zo doorgegeven, niet nog eens gedeeld.
 * De majoration valt onder de sleutel van de taxe d'habitation (BOI-IF-TH-70 § 110) en krijgt
 * dus geen eigen sleutel. Een waarde van 1 of meer is geen fractie en wordt niet gebruikt. */
const ALIAS = {
  tf: ['tf', 'tfb', 'taxe_fonciere', 'taxe_fonciere_bati', 'foncier_bati', 'fonciere'],
  teom: ['teom', 'ordures_menageres', 'huisvuil'],
  th: ['th', 'taxe_habitation', 'taxe_habitation_residence_secondaire', 'taxe_habitation_residences_secondaires', 'habitation'],
};
export function fraisUitWaarde(w) {
  if (!w || typeof w !== 'object') return null;
  const uit = {};
  for (const [sleutel, namen] of Object.entries(ALIAS)) {
    for (const n of namen) {
      const v = w[n];
      const getal = typeof v === 'number' ? v : v && typeof v === 'object' ? (v.fractie ?? v.waarde ?? null) : null;
      if (typeof getal === 'number' && Number.isFinite(getal) && getal > 0 && getal < 1) { uit[sleutel] = getal; break; }
    }
  }
  return Object.keys(uit).length ? uit : null;
}

/** Het getal vóór het procentteken in een tekst als "50 % van de valeur locative", als fractie. */
export function fractieUitTekst(t) {
  const m = /(\d+(?:[.,]\d+)?)\s*(?:%|procent)/.exec(String(t || ''));
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 100 ? n / 100 : null;
}

export function leesPeil(waarden) {
  const param = new Map((waarden.parameters || []).map((p) => [p.id, p]));
  const regels = new Map((waarden.rekenregels || []).map((r) => [r.id, r]));
  const duiding = new Map((waarden.duidingsregels || []).map((d) => [d.id, d]));

  const rev = param.get('p.fr.tf.revalorisation_valeurs_locatives');
  const herwaardering = vast(rev) && typeof rev.waarde === 'number' ? {
    coefficient: rev.waarde,
    jaar: rev.geldig_jaar,
    procent: Math.round((rev.waarde - 1) * 1000) / 10,
    weergave: rev.waarde_weergave,
    volgend: rev.aangekondigde_wijziging || null,
    bron_url: rev.bron_url,
  } : null;

  // Bezwaartermijn: alleen het deel voor de lokale directe belastingen (taxe foncière, taxe d'habitation).
  // De weergave in Peil noemt ook de inkomstenbelasting; die hoort hier niet.
  const bez = param.get('p.fr.lpf.bezwaartermijn');
  const bw = vast(bez) && bez.waarde && typeof bez.waarde === 'object' ? bez.waarde : null;
  const bezwaar = bw && Number.isInteger(bw.lokale_directe_belastingen_jaren_na_inning) && bw.einddatum ? {
    weergave: `uiterlijk ${bw.einddatum} van ${bw.lokale_directe_belastingen_jaren_na_inning === 1 ? 'het jaar' : `het ${bw.lokale_directe_belastingen_jaren_na_inning}e jaar`} na de inning`,
    bron_url: bez.bron_url,
  } : null;

  // Factor tussen revenu cadastral en valeur locative: de grondslag van de taxe foncière (art. 1388).
  const tfp = param.get('p.fr.tf.taxe_fonciere');
  const factor = vast(tfp) && tfp.waarde && typeof tfp.waarde === 'object' ? fractieUitTekst(tfp.waarde.grondslag) : null;

  const fr = param.get('p.fr.lokaal.frais_de_gestion');
  const frais = vast(fr) ? fraisUitWaarde(fr.waarde) : null;
  const fraisParam = fr || null;

  // Bereik van de opslag (majoration) op tweede woningen, als fracties uit Peil.
  const thp = param.get('p.fr.th.taxe_habitation_residence_secondaire');
  const zt = vast(thp) && thp.waarde && thp.waarde.majoration_zone_tendue;
  const opslagBereik = zt && Number.isFinite(zt.min) && Number.isFinite(zt.max) ? { min: Math.round(zt.min * 1000) / 10, max: Math.round(zt.max * 1000) / 10 } : null;

  const regelOk = (id) => vast(regels.get(id));
  return {
    versie: waarden.peilVersie,
    stand: waarden.stand,
    herwaardering,
    bezwaar,
    frais,
    fraisParam,
    factor,
    opslagBereik,
    factorPercentage: factor === null ? null : Math.round(factor * 1000) / 10,
    regel: (id) => regels.get(id) || null,
    regelVast: regelOk,
    alleRegelsVast: ['r.fr.tf.berekening', 'r.fr.teom.berekening', 'r.fr.th.residence_secondaire_berekening', 'r.fr.th.majoration'].every(regelOk),
    duiding: (id) => duiding.get(id) || null,
    parameter: (id) => param.get(id) || null,
    gebruikteIds: [...param.keys(), ...regels.keys(), ...duiding.keys()],
  };
}
