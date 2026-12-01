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

/**
 * Cadastrale grondslagen. De factor tussen revenu cadastral en valeur locative komt uit Peil
 * (p.fr.tf.taxe_fonciere, art. 1388) en staat hier niet: het revenu cadastral is `factor` maal de
 * valeur locative (als fractie). Zonder factor kan er niets worden afgeleid; dan blijft het
 * ontbrekende veld leeg en doet de bijbehorende regel niet mee.
 */
export function grondslagen({ rc, vl, factor = null }) {
  const heeftRc = Number.isFinite(rc) && rc > 0;
  const heeftVl = Number.isFinite(vl) && vl > 0;
  const f = Number.isFinite(factor) && factor > 0 ? factor : null;
  if (!heeftRc && !heeftVl) return { rc: null, vl: null, afgeleid: null };
  if (heeftRc && heeftVl) return { rc, vl, afgeleid: null };
  if (heeftRc) return f ? { rc, vl: rc / f, afgeleid: 'vl' } : { rc, vl: null, afgeleid: null };
  return f ? { rc: vl * f, vl, afgeleid: 'rc' } : { rc: null, vl, afgeleid: null };
}

const geheel = (n) => Math.round(n);

/**
 * @param {object} inv
 * @param {number|null} inv.rc          revenu cadastral (kolom Base, taxe foncière)
 * @param {number|null} inv.vl          valeur locative (aanslag taxe d'habitation)
 * @param {'tweede'|'hoofdverblijf'|'leeg'} inv.situatie
 * @param {object} inv.tarief           {tfb, tfnb, teom, th, th_gemeente, majoratie} in procent, uit het DGFiP-bestand
 * @param {number|null} inv.factor      revenu cadastral als fractie van de valeur locative, uit Peil
 * @param {object|null} inv.frais       {tf, teom, th} als fractie (0,03 = 3 procent), uit Peil; null = niet vastgesteld.
 *                                      De frais van de taxe d'habitation gelden ook over de majoration (BOI-IF-TH-70 § 110).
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

  // Beheerskosten: alleen als Peil ze heeft vastgesteld; per regel de fractie uit Peil, over de al
  // afgeronde cotisatie van die regel. Het bedrag zelf wordt op de hele euro afgerond: art. 1657 CGI
  // zegt dat niet uitdrukkelijk (Peil: "niet vastgesteld"), dit is de keuze die optelbaar en
  // narekenbaar blijft. De majoration valt onder de frais van de taxe d'habitation.
  let fraisBedrag = null;
  const fraisDelen = [];
  if (frais) {
    fraisBedrag = 0;
    for (const l of lijnen) {
      if (l.status !== 'berekend') continue;
      const fractie = l.id === 'majoratie' ? frais.th : frais[l.id];
      if (!Number.isFinite(fractie)) continue;
      const b = afrondEuro(l.bedrag * fractie);
      fraisDelen.push({ id: l.id, fractie, bedrag: b });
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

/**
 * Vergelijking met het totaal op de aanslag van de gebruiker.
 * Een groot verschil met bezwaarverwijzing komt alleen voor als de aanslag HOGER is dan de raming;
 * bij een lagere aanslag wijst de uitkomst op een mogelijke vrijstelling of ontheffing.
 */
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
    oorzaken.push('vrijstelling', 'jaar', 'grond_bijgebouw');
  }
  oorzaken.push('fout');
  const verklaardDoorTarief = jaarVerschil != null && Math.abs(verschil) <= Math.abs(jaarVerschil) * 1.5 + 2;
  return { verschil, pct, uitkomst: verschil > 0 ? 'hoger' : 'lager', oorzaken, briefhulp: verschil > 0 && groot && !verklaardDoorTarief };
}

/** Euro's in Nederlandse notatie, hele euro's. */
export function euro(n) {
  return '€ ' + new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 0 }).format(Math.round(n));
}
/** Tarief in procent met twee decimalen. */
export function procent(n) {
  return new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + ' %';
}
