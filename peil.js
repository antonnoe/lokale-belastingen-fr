/* Peil: het parameterregister van Communities Abroad (privé). De waarden en regels staan als
 * kopie in peil/waarden.json (scripts/sync-peil.mjs). Deze module leest die kopie en maakt de
 * Peil-stempel; ze heeft geen DOM nodig behalve in stempelHtml en raakt de rekenkern niet. */

export const PEIL_UITLEG_URL = 'https://infofrankrijk.com/ons-manifest-hoe-wij-werken/';
// Toolkaart van deze tool op communitiesabroad.com; ontstaat uit Peil zodra de tool daar gebruikt_in heeft.
export const PEIL_KAART_URL = 'https://communitiesabroad.com/manifest/tool/lokale-belastingen';

const MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

export function standNl(stand) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(stand || '');
  return m ? `${parseInt(m[3], 10)} ${MAANDEN[parseInt(m[2], 10) - 1]} ${m[1]}` : String(stand || '');
}
export function standKort(stand) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(stand || '');
  return m ? `${parseInt(m[3], 10)}-${parseInt(m[2], 10)}-${m[1]}` : String(stand || '');
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Vaste vlag: de toolkaart op communitiesabroad.com geeft HTTP 200 (gecontroleerd 01-12-2026, na de Peil-export op 1.18.14).
// Staat de kaart ooit weer niet op 200, zet dit dan op false: het stempel toont dan geen link.
export const KAART_BESTAAT = true;

/** Compacte stempel, zelfde opmaak als in Vastgoedtransactie; met link naar de toolkaart zodra die bestaat. */
export function stempelHtml(stand, versie) {
  const wat = `versie ${versie || 'onbekend'}, stand ${standKort(stand)}`;
  const aria = `Gerekend met Peil, ${versie ? 'versie ' + versie + ', ' : ''}stand ${standNl(stand)}` + (KAART_BESTAAT ? ', bekijk wat er gecontroleerd is' : '');
  const open = KAART_BESTAAT
    ? `<a class="peil-stempel" href="${PEIL_KAART_URL}" target="_blank" rel="noopener" aria-label="${esc(aria)}">`
    : `<span class="peil-stempel" role="img" aria-label="${esc(aria)}">`;
  const dicht = KAART_BESTAAT ? '</a>' : '</span>';
  const pijl = KAART_BESTAAT ? '<span class="peil-pijl" aria-hidden="true">&#8599;</span>' : '';
  return `${open}<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false"><circle cx="20" cy="20" r="18.5" fill="#fff" stroke="#800000" stroke-width="1.6"/><circle cx="20" cy="20" r="14.5" fill="none" stroke="#800000" stroke-width="1"/><path d="M13.5 20.5 L18 25 L26.5 15.5" fill="none" stroke="#800000" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="peil-stempel__tk" aria-hidden="true"><span class="peil-stempel__t1">Gerekend met Peil</span><span class="peil-stempel__t2">${esc(wat)}${pijl}</span></span>${dicht}`;
}
