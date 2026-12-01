/* Rekenkern lokale belastingen op een woning in Frankrijk.
 *
 * Zuivere functies, geen DOM, geen netwerk. Alle percentages komen binnen als argument:
 *   - de tarieven per gemeente uit tarieven/<dep>.json (DGFiP),
 *   - de beheerskosten (frais de gestion) uit Peil, via peil-lezer.js.
 * Er staat geen enkel percentage in deze code. Ontbreekt een tarief of een Peil-waarde,
 * dan staat de regel er met status "niet_geteld" en een reden, en doet hij niet mee.
 *
 * Rekenregels in Peil: r.fr.tf.berekening, r.fr.teom.berekening,
 * r.fr.th.residence_secondaire_berekening en r.fr.th.majoration.
 */

export const SITUATIES = ['tweede', 'hoofdverblijf', 'leeg'];

/** Afronden op hele euro's per belastingregel, zoals op de aanslag (afronding: zie Peil-rekenregel). */
export function afrondEuro(x) {
  return Math.round(x + 1e-9);
}

/** Cadastrale grondslagen. De valeur locative is tweemaal het revenu cadastral (Peil: grondslag 50 %). */
export function grondslagen({ rc, vl }) {
  const heeftRc = Number.isFinite(rc) && rc > 0;
  const heeftVl = Number.isFinite(vl) && vl > 0;
  if (!heeftRc && !heeftVl) return { rc: null, vl: null, afgeleid: null };
  if (heeftRc && heeftVl) return { rc, vl, afgeleid: null };
  if (heeftRc) return { rc, vl: rc * 2, afgeleid: 'vl' };
  return { rc: vl / 2, vl, afgeleid: 'rc' };
}

const geheel = (n) => Math.round(n);

/**
 * @param {object} inv
 * @param {number|null} inv.rc          revenu cadastral (kolom Base, taxe foncière)
 * @param {number|null} inv.vl          valeur locative (aanslag taxe d'habitation)
 * @param {'tweede'|'hoofdverblijf'|'leeg'} inv.situatie
 * @param {object} inv.tarief           {tfb, tfnb, teom, th, th_gemeente, majoratie} in procent, uit het DGFiP-bestand
 * @param {object|null} inv.frais       {tf, teom, th, majoratie} in procent, uit Peil; null = niet vastgesteld
 */
export function bereken(inv) {
  const { situatie, tarief, frais = null } = inv;
  if (!SITUATIES.includes(situatie)) throw new Error('Onbekende situatie: ' + situatie);
  if (!tarief) throw new Error('Geen tarieven');
  const g = grondslagen(inv);
  const lijnen = [];
  const niet = (id, reden) => lijnen.push({ id, bedrag: null, status: 'niet_geteld', reden });

  // Taxe foncière (bebouwd)
  if (g.rc !== null && tarief.tfb != null) {
    lijnen.push({ id: 'tf', grondslag: g.rc, tarief: tarief.tfb, bedrag: afrondEuro(g.rc * tarief.tfb / 100), status: 'berekend' });
  } else niet('tf', g.rc === null ? 'geen revenu cadastral ingevuld' : 'geen tarief in het bestand');

  // Huisvuilbelasting
  if (g.rc !== null && tarief.teom != null) {
    lijnen.push({ id: 'teom', grondslag: g.rc, tarief: tarief.teom, bedrag: afrondEuro(g.rc * tarief.teom / 100), status: 'berekend' });
  } else niet('teom', tarief.teom == null ? 'geen_tarief' : 'geen revenu cadastral ingevuld');

  // Taxe d'habitation en opslag
  if (situatie === 'tweede') {
    if (g.vl !== null && tarief.th != null) {
      lijnen.push({ id: 'th', grondslag: g.vl, tarief: tarief.th, bedrag: afrondEuro(g.vl * tarief.th / 100), status: 'berekend' });
      if (tarief.majoratie != null && tarief.majoratie > 0 && tarief.th_gemeente != null) {
        lijnen.push({
          id: 'majoratie', grondslag: g.vl, tarief: tarief.th_gemeente, opslagPct: tarief.majoratie,
          bedrag: afrondEuro(g.vl * tarief.th_gemeente / 100 * tarief.majoratie / 100), status: 'berekend',
        });
      } else {
        lijnen.push({ id: 'majoratie', bedrag: 0, status: 'geen_opslag' });
      }
    } else niet('th', g.vl === null ? 'geen cadastrale waarde ingevuld' : 'geen tarief in het bestand');
  } else {
    lijnen.push({ id: 'th', bedrag: 0, status: situatie === 'hoofdverblijf' ? 'hoofdverblijf' : 'leeg' });
  }

  // Beheerskosten: alleen als Peil ze heeft vastgesteld; per regel het percentage uit Peil.
  let fraisBedrag = null;
  const fraisDelen = [];
  if (frais) {
    fraisBedrag = 0;
    for (const l of lijnen) {
      if (l.status !== 'berekend') continue;
      const pct = frais[l.id];
      if (pct == null) continue;
      const b = afrondEuro(l.bedrag * pct / 100);
      fraisDelen.push({ id: l.id, pct, bedrag: b });
      fraisBedrag += b;
    }
  }

  const som = lijnen.reduce((s, l) => s + (l.status === 'berekend' ? l.bedrag : 0), 0);
  const totaal = som + (fraisBedrag || 0);
  return {
    situatie, grondslag: g, lijnen,
    frais: { geteld: frais !== null, bedrag: fraisBedrag, delen: fraisDelen },
    subtotaal: som, totaal, perMaand: totaal / 12,
    onvolledig: lijnen.some((l) => l.status === 'niet_geteld'),
  };
}

/** Verschil in euro voor deze woning tussen twee tariefjaren (zelfde grondslag en situatie). */
export function verschilTussenJaren(inv, tariefOud, tariefNieuw) {
  const a = bereken({ ...inv, tarief: tariefOud });
  const b = bereken({ ...inv, tarief: tariefNieuw });
  return { oud: a.totaal, nieuw: b.totaal, verschil: b.totaal - a.totaal };
}

/** Vergelijking met het totaal op de aanslag van de gebruiker. */
export function vergelijk(berekend, aanslag, { jaarVerschil = null } = {}) {
  if (!Number.isFinite(aanslag) || aanslag <= 0) return null;
  const verschil = aanslag - berekend.totaal;
  const pct = berekend.totaal > 0 ? verschil / berekend.totaal * 100 : null;
  const oorzaken = [];
  const groot = pct !== null && Math.abs(pct) > 10;
  if (Math.abs(verschil) <= 2) {
    return { verschil, pct, uitkomst: 'gelijk', oorzaken, briefhulp: false };
  }
  if (verschil > 0) {
    oorzaken.push('jaar'); // de tarieven in het bestand lopen een jaar achter
    if (berekend.onvolledig) oorzaken.push('regel_ontbreekt');
    if (!berekend.frais.geteld) oorzaken.push('beheerskosten');
    oorzaken.push('grond_bijgebouw');
  } else {
    oorzaken.push('jaar', 'vrijstelling', 'grond_bijgebouw');
  }
  oorzaken.push('fout');
  const verklaardDoorTarief = jaarVerschil != null && Math.abs(verschil) <= Math.abs(jaarVerschil) * 1.5 + 2;
  return { verschil, pct, uitkomst: verschil > 0 ? 'hoger' : 'lager', oorzaken, briefhulp: groot && !verklaardDoorTarief };
}

/** Euro's in Nederlandse notatie, hele euro's. */
export function euro(n) {
  return '€ ' + new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 0 }).format(Math.round(n));
}
/** Tarief in procent met twee decimalen. */
export function procent(n) {
  return new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + ' %';
}
