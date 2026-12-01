/* Leest peil/waarden.json (kopie uit Peil) en geeft de tool precies wat hij nodig heeft.
 * Alles wat Peil niet (vastgesteld) heeft, komt als null terug, zodat de tool het zichtbaar
 * weglaat in plaats van te raden. Geen enkel getal staat hier zelf. */

const vast = (x) => x && x.status === 'vastgesteld';

/** Zoekt in de waarde van p.fr.lokaal.frais_de_gestion het percentage per belasting. */
const ALIAS = {
  tf: ['tf', 'tfb', 'taxe_fonciere', 'taxe_fonciere_bati', 'foncier_bati', 'fonciere'],
  teom: ['teom', 'ordures_menageres', 'huisvuil'],
  th: ['th', 'taxe_habitation', 'taxe_habitation_residence_secondaire', 'habitation'],
  majoratie: ['majoratie', 'majoration', 'opslag'],
};
export function fraisUitWaarde(w) {
  if (!w || typeof w !== 'object') return null;
  const uit = {};
  for (const [sleutel, namen] of Object.entries(ALIAS)) {
    for (const n of namen) {
      const v = w[n];
      const getal = typeof v === 'number' ? v : v && typeof v === 'object' ? (v.procent ?? v.percentage ?? v.tarief ?? null) : null;
      if (typeof getal === 'number' && Number.isFinite(getal)) { uit[sleutel] = getal; break; }
    }
  }
  return Object.keys(uit).length ? uit : null;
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

  const bez = param.get('p.fr.lpf.bezwaartermijn');
  const bezwaar = vast(bez) ? { weergave: bez.waarde_weergave, bron_url: bez.bron_url } : null;

  const fr = param.get('p.fr.lokaal.frais_de_gestion');
  const frais = vast(fr) ? fraisUitWaarde(fr.waarde) : null;
  const fraisParam = fr || null;

  const regelOk = (id) => vast(regels.get(id));
  return {
    versie: waarden.peilVersie,
    stand: waarden.stand,
    herwaardering,
    bezwaar,
    frais,
    fraisParam,
    regel: (id) => regels.get(id) || null,
    regelVast: regelOk,
    alleRegelsVast: ['r.fr.tf.berekening', 'r.fr.teom.berekening', 'r.fr.th.residence_secondaire_berekening', 'r.fr.th.majoration'].every(regelOk),
    duiding: (id) => duiding.get(id) || null,
    parameter: (id) => param.get(id) || null,
    gebruikteIds: [...param.keys(), ...regels.keys(), ...duiding.keys()],
  };
}
