/* Lokale belastingen op een woning in Frankrijk: de schil om de rekenkern.
 * Statisch: leest alleen bestanden uit dit project (tarieven/, peil/), nooit live een externe bron.
 * Invoer blijft op het toestel (localStorage, wisbaar). Geen meting, geen account. */
import { bereken, verschilTussenJaren, vergelijk, euro, procent } from './kern.js';
import { zoekGemeenten, leesGetal, formatGetal, suggesties, gemeentenMetPostcode, kommaAlsDuizendtal } from './zoek.js';
import { leesPeil } from './peil-lezer.js';
import { stempelHtml, standNl } from './peil.js';

const DOSSIER_API = 'https://www.dossierfrankrijk.nl/api/pending';
const DOSSIER_IMPORT = 'https://dossierfrankrijk.nl/importeer?id=';
const DOSSIER_NIEUW = 'https://dossierfrankrijk.nl/nieuw?';
const KALENDER_URL = 'https://infofrankrijk.com/fiscale-kalender-frankrijk/';
const TAXE_FONCIERE_URL = 'https://infofrankrijk.com/de-taxe-fonciere-onroerendgoedbelasting/';
const TAXE_DHABITATION_URL = 'https://infofrankrijk.com/taxe-dhabitation-tweede-woning/';
const BRIEFHULP_URL = 'https://briefhulp-fr.vercel.app';
const GEMEENTE_BELASTING_URL = 'https://www.impots.gouv.fr/particulier';
const SERVICE_PUBLIC_TH = 'https://www.service-public.gouv.fr/particuliers/vosdroits/F42';
const SLEUTEL = 'lbfr.invoer.v1';
const BEWAARD = 'lbfr.bewaard.v1';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
if (params.get('weergave') === 'module' || params.get('module') === '1') document.body.classList.add('module');

function h(tag, attr, ...kinderen) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'tekst') e.textContent = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinderen.flat()) {
    if (kind === null || kind === undefined || kind === false) continue;
    e.append(kind.nodeType ? kind : document.createTextNode(String(kind)));
  }
  return e;
}
const fr = (t) => h('b', {}, t);

const staat = { index: null, deps: new Map(), peil: null, gemeente: null, dep: null, rc: null, vl: null, situatie: 'tweede', verhuur: false, aanslag: null, kommaVraag: null, kommaNee: null };
let peil = null;

async function laadJson(pad) {
  const r = await fetch(pad, { cache: 'no-cache' });
  if (!r.ok) throw new Error(pad + ': HTTP ' + r.status);
  return r.json();
}
async function laadIndex() {
  if (!staat.index) staat.index = laadJson('tarieven/index.json').then((j) => j.gemeenten);
  return staat.index;
}
async function laadDep(dep) {
  if (!staat.deps.has(dep)) staat.deps.set(dep, laadJson(`tarieven/${dep}.json`));
  return staat.deps.get(dep);
}

/* ---------- Opslag op het toestel ---------- */
function bewaarInvoer() {
  try {
    localStorage.setItem(SLEUTEL, JSON.stringify({
      insee: staat.gemeente ? staat.gemeente.insee : null, rc: $('rc').value, vl: $('vl').value,
      situatie: staat.situatie, verhuur: staat.verhuur, aanslag: $('aanslag').value,
    }));
  } catch { /* privémodus: geen opslag, geen fout */ }
}
function leesInvoer() {
  try { return JSON.parse(localStorage.getItem(SLEUTEL) || 'null'); } catch { return null; }
}

/* ---------- Gemeente zoeken ---------- */
const gemInput = $('gemeente');
const lijstEl = $('gemeente-lijst');
const pcUitInvoer = () => (/^\d{5}$/.test(gemInput.value.trim()) ? gemInput.value.trim() : undefined);
let treffers = [];
let actief = -1;

function sluitLijst() { lijstEl.hidden = true; gemInput.setAttribute('aria-expanded', 'false'); gemInput.removeAttribute('aria-activedescendant'); actief = -1; }
function toonLijst(items, melding) {
  lijstEl.replaceChildren();
  if (melding) lijstEl.append(h('li', { class: 'geen', role: 'option', 'aria-disabled': 'true' }, melding));
  items.forEach((g, i) => {
    const pcs = g[2] ? g[2].split(',') : [];
    const pc = pcs.length > 3 ? `${pcs[0]} en ${pcs.length - 1} andere postcodes` : pcs.join(', ');
    lijstEl.append(h('li', { role: 'option', id: 'gem-' + i, 'aria-selected': 'false', 'data-i': String(i) }, g[1], h('small', {}, [pc, 'departement ' + g[3]].filter(Boolean).join(' · '))));
  });
  lijstEl.hidden = false;
  gemInput.setAttribute('aria-expanded', 'true');
}
function markeer(i) {
  const li = lijstEl.querySelectorAll('li[role=option]:not(.geen)');
  li.forEach((e, n) => e.setAttribute('aria-selected', String(n === i)));
  actief = i;
  if (li[i]) { gemInput.setAttribute('aria-activedescendant', li[i].id); li[i].scrollIntoView({ block: 'nearest' }); }
}
async function zoekNu() {
  const q = gemInput.value;
  if (q.trim().length < 2) { sluitLijst(); return; }
  try {
    const lijst = await laadIndex();
    treffers = zoekGemeenten(lijst, q);
    if (!treffers.length) {
      const sug = suggesties(lijst, q);
      if (sug.length) { treffers = sug; toonLijst(sug, sug.length === 1 ? `Bedoel je ${sug[0][1]}?` : 'Bedoel je een van deze?'); }
      else toonLijst([], 'Niet gevonden. Probeer de postcode, of de naam van de nieuwe gemeente als de uwe is samengevoegd.');
    } else toonLijst(treffers);
    actief = -1;
  } catch {
    toonLijst([], 'De lijst met gemeenten kon niet worden geladen. Probeer het later opnieuw.');
  }
}
gemInput.addEventListener('input', () => { if (staat.gemeente && gemInput.value !== staat.gemeente.label) { staat.gemeente = null; $('wijzig').hidden = true; $('gemeente-status').textContent = ''; render(); } zoekNu(); });
$('wijzig').addEventListener('click', () => { gemInput.focus(); gemInput.select(); });
gemInput.addEventListener('focus', () => { laadIndex().catch(() => {}); });
gemInput.addEventListener('keydown', (e) => {
  if (lijstEl.hidden) return;
  const n = treffers.length;
  if (e.key === 'ArrowDown') { e.preventDefault(); markeer((actief + 1) % n); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); markeer((actief - 1 + n) % n); }
  else if (e.key === 'Enter') { if (actief >= 0) { e.preventDefault(); kies(treffers[actief], pcUitInvoer()); } else if (n === 1) { e.preventDefault(); kies(treffers[0], pcUitInvoer()); } }
  else if (e.key === 'Escape') sluitLijst();
});
lijstEl.addEventListener('mousedown', (e) => { e.preventDefault(); });
lijstEl.addEventListener('click', (e) => {
  const li = e.target.closest('li[data-i]');
  if (li) kies(treffers[Number(li.dataset.i)], pcUitInvoer());
});
document.addEventListener('click', (e) => { if (!e.target.closest('.zoek')) sluitLijst(); });

async function kies(g, voorkeurPc) {
  sluitLijst();
  const st = $('gemeente-status');
  st.textContent = 'Tarieven laden…';
  try {
    const dep = await laadDep(g[3]);
    const c = dep.gemeenten[g[0]];
    if (!c) throw new Error('niet in departementsbestand');
    staat.dep = dep;
    staat.gemeente = { insee: g[0], naam: c.n, epci: c.e, postcodes: c.p, jaren: c.j, label: g[1], dep: g[3], depNaam: dep.naam };
    const pcs = g[2] ? g[2].split(',') : [];
    const pc = voorkeurPc && pcs.includes(voorkeurPc) ? voorkeurPc : pcs[0];
    staat.gemeente.label = pc ? `${pc} ${g[1]}` : g[1];
    gemInput.value = staat.gemeente.label;
    $('wijzig').hidden = false;
    st.textContent = `✓ Gevonden: ${c.n}${c.e ? ', ' + c.e : ''}`;
    bewaarInvoer();
    render();
  } catch {
    staat.gemeente = null; $('wijzig').hidden = true;
    st.textContent = 'De tarieven van deze gemeente konden niet worden geladen. Probeer het later opnieuw.';
    render();
  }
}

/* ---------- Invoervelden ---------- */
function veldWaarde(id, melding) {
  const el = $(id);
  const t = el.value.trim();
  if (!t) { if (melding) $(melding).textContent = ''; return null; }
  const n = leesGetal(t);
  if (!Number.isFinite(n)) { if (melding) $(melding).textContent = 'Dit is geen getal. Vul alleen cijfers in, bijvoorbeeld 2.000.'; return null; }
  return n;
}
function leesVelden() {
  staat.rc = veldWaarde('rc', 'rc-melding');
  staat.vl = veldWaarde('vl', 'vl-melding');
  staat.aanslag = veldWaarde('aanslag');
  // "1,500" leest als 1,5: bij een uitkomst onder de tien euro vraagt de schil of 1.500 bedoeld is.
  staat.kommaVraag = null;
  for (const id of ['rc', 'vl']) {
    const ruw = $(id).value;
    const k = kommaAlsDuizendtal(ruw);
    if (k !== null && ruw !== staat.kommaNee) { staat.kommaVraag = { id, ruw, getal: k }; break; }
  }
  const rcm = $('rc-melding');
  if (staat.kommaVraag && staat.kommaVraag.id === 'rc') { rcm.textContent = ''; }
  else if (staat.rc !== null) {
    if (staat.rc > 1000000 || staat.rc < 1) { rcm.textContent = 'Dit getal valt buiten wat gebruikelijk is (1 tot 1.000.000 euro). Controleer het op je aanslag.'; staat.rc = null; }
    else if (staat.rc < 300) rcm.textContent = 'Weet je het zeker? Dat is ongewoon laag voor een woning. Het gaat om het getal in de kolom Base, niet om het bedrag dat je moet betalen.';
    else rcm.textContent = '';
  }
  const vlm = $('vl-melding');
  if (staat.kommaVraag && staat.kommaVraag.id === 'vl') vlm.textContent = '';
  else if (staat.vl !== null && (staat.vl > 2000000 || staat.vl < 1)) { vlm.textContent = 'Dit getal valt buiten wat gebruikelijk is. Controleer het op je aanslag.'; staat.vl = null; }
  else if (staat.vl !== null) vlm.textContent = '';
  staat.situatie = (document.querySelector('input[name=situatie]:checked') || {}).value || 'tweede';
  staat.verhuur = $('verhuur').checked;
}
for (const id of ['rc', 'vl', 'aanslag']) {
  $(id).addEventListener('input', () => { leesVelden(); bewaarInvoer(); render(); });
  $(id).addEventListener('blur', () => { if (kommaAlsDuizendtal($(id).value) !== null && $(id).value !== staat.kommaNee) return; const n = leesGetal($(id).value); if (Number.isFinite(n)) $(id).value = formatGetal(n); });
}
document.querySelectorAll('input[name=situatie]').forEach((e) => e.addEventListener('change', () => { leesVelden(); bewaarInvoer(); render(); }));
$('verhuur').addEventListener('change', () => { leesVelden(); bewaarInvoer(); render(); });
function schakel(knopId, blokId, open) {
  const knop = $(knopId), blok = $(blokId);
  const nu = open === undefined ? knop.getAttribute('aria-expanded') !== 'true' : open;
  knop.setAttribute('aria-expanded', String(nu));
  blok.hidden = !nu;
}
$('vl-knop').addEventListener('click', () => { schakel('vl-knop', 'vl-blok'); });
$('aanslag-knop').addEventListener('click', () => { schakel('aanslag-knop', 'aanslag-blok'); if ($('aanslag-knop').getAttribute('aria-expanded') === 'true') $('aanslag').focus(); });
$('wis').addEventListener('click', () => {
  try { localStorage.removeItem(SLEUTEL); localStorage.removeItem(BEWAARD); } catch { /* niets */ }
  staat.gemeente = null; staat.kommaNee = null; gemInput.value = ''; $('wijzig').hidden = true; $('gemeente-status').textContent = '';
  for (const id of ['rc', 'vl', 'aanslag']) $(id).value = '';
  document.querySelector('input[name=situatie][value=tweede]').checked = true; $('verhuur').checked = false;
  leesVelden(); render();
});

/* ---------- Uitkomst ---------- */
const uit = $('uitkomst');
const RR = { tf: 'r.fr.tf.berekening', teom: 'r.fr.teom.berekening', th: 'r.fr.th.residence_secondaire_berekening', majoratie: 'r.fr.th.majoration' };

function tariefVan(w) { return { tfb: w[0], tfnb: w[1], teom: w[2], th: w[3], th_gemeente: w[4], majoratie: w[5] }; }
function nieuwsteJaar(g) { return Object.keys(g.jaren).map(Number).sort((a, b) => a - b).pop(); }

function bronRegel(id, jaar) {
  const rr = peil && peil.regelVast(RR[id]);
  let extra = '';
  if (rr) {
    extra = ' · Peil';
    if (id === 'majoratie') {
      const b = peil.opslagBereik;
      extra = b ? ` · Peil: ${b.min} tot ${b.max} procent, CGI art. 1407 ter` : ' · Peil, CGI art. 1407 ter';
    }
  }
  return h('span', { class: 'bron' }, `DGFiP ${jaar}` + extra);
}

function rij(naam, hoe, bron, bedrag, klasse) {
  return h('tr', { class: klasse || null }, h('th', { scope: 'row' }, h('span', { class: 'fr' }, naam), hoe ? h('span', { class: 'hoe' }, hoe) : null, bron), h('td', {}, bedrag));
}

function lijnRijen(res, g, jaar) {
  const rijen = [];
  const per = Object.fromEntries(res.lijnen.map((l) => [l.id, l]));
  const t = per.tf;
  rijen.push(t.status === 'berekend'
    ? rij('Taxe foncière', `${euro(t.grondslag)} × ${procent(t.tarief)} (gemeente, intercommunalité en kleinere heffingen samen)`, bronRegel('tf', jaar), euro(t.bedrag))
    : rij('Taxe foncière', 'Vul het revenu cadastral in om dit bedrag te zien.', null, 'nog niet', 'leeg'));
  const o = per.teom;
  if (o.status === 'berekend') rijen.push(rij('Huisvuilbelasting (TEOM)', `${euro(o.grondslag)} × ${procent(o.tarief)}`, bronRegel('teom', jaar), euro(o.bedrag)));
  else if (o.reden === 'geen_tarief') rijen.push(rij('Huisvuilbelasting (TEOM)', `In het DGFiP-bestand staat voor ${g.naam} geen TEOM-tarief. Dat kan betekenen dat de gemeente een andere vorm van huisvuilheffing gebruikt (een redevance, of een tarief per zone). Kijk op je aanslag.`, h('span', { class: 'bron' }, `DGFiP ${jaar}`), 'niet geteld', 'leeg'));
  else rijen.push(rij('Huisvuilbelasting (TEOM)', 'Vul het revenu cadastral in om dit bedrag te zien.', null, 'nog niet', 'leeg'));
  const th = per.th;
  if (th.status === 'berekend') rijen.push(rij('Taxe d\'habitation, tweede woning', `cadastrale huurwaarde ${euro(th.grondslag)} × ${procent(th.tarief)}`, bronRegel('th', jaar), euro(th.bedrag)));
  else if (th.status === 'hoofdverblijf') rijen.push(rij('Taxe d\'habitation', 'Voor een hoofdverblijf is de taxe d\'habitation afgeschaft. Je betaalt hem dus niet.', null, euro(0), 'leeg'));
  else if (th.status === 'leeg') rijen.push(rij('Taxe d\'habitation', 'Niet van toepassing op een woning die leeg en niet gemeubileerd is. Daarvoor kan een andere belasting gelden: zie "Wat deze tool niet weet".', null, 'niet geteld', 'leeg'));
  else rijen.push(rij('Taxe d\'habitation, tweede woning', 'Vul het revenu cadastral in (of de valeur locative) om dit bedrag te zien.', null, 'nog niet', 'leeg'));
  const m = per.majoratie;
  if (m && m.status === 'berekend') rijen.push(rij('Opslag tweede woning (majoration)', `${g.naam} heft ${new Intl.NumberFormat('nl-NL').format(m.opslagPct)} % opslag op het gemeentedeel: ${euro(m.grondslag)} × ${procent(m.tarief)} × ${new Intl.NumberFormat('nl-NL').format(m.opslagPct)} %`, bronRegel('majoratie', jaar), euro(m.bedrag)));
  else if (m && m.status === 'geen_opslag') rijen.push(rij('Opslag tweede woning (majoration)', `${g.naam} heft in ${jaar} geen opslag op tweede woningen.`, h('span', { class: 'bron' }, `DGFiP ${jaar}`), euro(0), 'leeg'));
  // Beheerskosten
  if (res.frais.geteld) {
    const nl = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2 });
    const delen = res.frais.delen.map((d) => `${nl.format(d.fractie * 100)} % op ${{ tf: 'de taxe foncière', teom: 'de TEOM', th: 'de taxe d\'habitation', majoratie: 'de opslag' }[d.id]}`).join(', ');
    rijen.push(rij('Beheerskosten (frais de gestion)', `Een klein percentage dat de Franse staat bovenop elke belasting zet: ${delen}. Per regel afgerond op hele euro\'s.`, h('span', { class: 'bron' }, 'CGI art. 1641'), euro(res.frais.bedrag)));
  } else {
    rijen.push(rij('Beheerskosten (frais de gestion)', 'Een klein percentage bovenop elke regel. Deze tool heeft het percentage niet kunnen lezen en telt het daarom niet mee.', h('span', { class: 'bron' }, 'CGI art. 1641'), 'niet geteld', 'leeg'));
  }
  return rijen;
}

function renderTarieven(g) {
  const jaar = nieuwsteJaar(g);
  const w = tariefVan(g.jaren[jaar]);
  const lijst = h('ul', {},
    h('li', {}, fr('Taxe foncière'), ` ${procent(w.tfb)}`),
    h('li', {}, fr('Huisvuilbelasting (TEOM)'), w.teom != null ? ` ${procent(w.teom)}` : ' geen tarief in het bestand (de gemeente werkt mogelijk met een redevance of met zones)'),
    h('li', {}, fr('Taxe d\'habitation'), ` ${procent(w.th)} (alleen voor een tweede woning)`),
    h('li', {}, fr('Opslag tweede woning (majoration)'), w.majoratie ? ` ja, ${new Intl.NumberFormat('nl-NL').format(w.majoratie)} % op het gemeentedeel` : ' nee, deze gemeente heft geen opslag'));
  return h('div', {}, h('h2', {}, `Tarieven in ${g.naam}, ${jaar}`),
    h('div', { class: 'jaarnoot' }, 'Dit zijn de tarieven van de gemeente. Vul hiernaast het revenu cadastral in om te zien wat dat voor je woning betekent.'),
    h('div', { class: 'blok' }, lijst));
}

function dossierTekst(g, res, jaar, inv) {
  const r = (l) => `- ${l}`;
  const regels = [`Lokale belastingen op een woning in ${g.naam} (INSEE ${g.insee}), geraamd met de tarieven van ${jaar}.`, ''];
  regels.push(`Situatie: ${{ tweede: 'tweede woning, gemeubileerd', hoofdverblijf: 'hoofdverblijf', leeg: 'leeg en niet gemeubileerd' }[res.situatie]}${inv.verhuur ? ', wordt ook verhuurd' : ''}`);
  regels.push(`Revenu cadastral: ${res.grondslag.rc !== null ? euro(res.grondslag.rc) : 'niet ingevuld'}`);
  if (res.situatie === 'tweede') regels.push(`Valeur locative: ${res.grondslag.vl !== null ? euro(res.grondslag.vl) : 'niet ingevuld'}`);
  regels.push('');
  const naam = { tf: 'Taxe foncière', teom: 'Huisvuilbelasting (TEOM)', th: 'Taxe d\'habitation', majoratie: 'Opslag tweede woning (majoration)' };
  for (const l of res.lijnen) {
    if (l.status === 'berekend') regels.push(r(`${naam[l.id]}: ${euro(l.bedrag)} (${euro(l.grondslag)} × ${procent(l.tarief)}${l.opslagPct ? ' × ' + l.opslagPct + ' %' : ''})`));
  }
  regels.push(r(res.frais.geteld ? `Beheerskosten (frais de gestion): ${euro(res.frais.bedrag)}` : 'Beheerskosten (frais de gestion): niet geteld'));
  regels.push('', `Totaal per jaar: ${euro(res.totaal)} (ongeveer ${euro(res.perMaand)} per maand)`);
  regels.push('', 'Het bedrag op de aanslag kan enkele euro\'s afwijken door afronding.');
  regels.push('', `Raming met de tarieven van ${jaar}; de aanslag van ${jaar + 1} gebruikt de tarieven van dat jaar en kan afwijken.`);
  regels.push(`Bron tarieven: DGFiP, Fiscalité locale des particuliers, Licence Ouverte 2.0. Gerekend met Peil (dagelijks gecontroleerd tegen de officiële bronnen), versie ${peil.versie}, stand ${standNl(peil.stand)}.`);
  return regels.join('\n');
}

async function naarDossier(knop, statusEl, g, res, jaar, inv) {
  const titel = `Lokale belastingen ${g.naam}: raming ${euro(res.totaal)} per jaar | tarieven ${jaar} | ${new Date().toLocaleDateString('nl-NL')}`;
  const inhoud = dossierTekst(g, res, jaar, inv);
  knop.disabled = true;
  statusEl.className = 'dossier-status';
  statusEl.replaceChildren(h('p', { class: 'hulp' }, 'Bezig met klaarzetten…'));
  const openKnop = (href, tekst) => h('a', { class: 'btn vol open-dossier', href, target: '_blank', rel: 'noopener' }, tekst);
  try {
    const r = await fetch(DOSSIER_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ titel, inhoud, sourceGeneratedAt: new Date().toISOString(), promptPath: 'wonen.lokale-belastingen' }) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const { id } = await r.json();
    if (!id) throw new Error('geen id');
    statusEl.replaceChildren(openKnop(DOSSIER_IMPORT + encodeURIComponent(id), 'Open in DossierFrankrijk'), h('p', { class: 'hulp' }, 'Jouw berekening staat klaar. Kies daar de map waarin je hem bewaart.'));
  } catch {
    // Zelfde terugval als Café Claude: een gewone link met de tekst erin.
    const u = DOSSIER_NIEUW + new URLSearchParams({ titel, inhoud: inhoud.slice(0, 1800) }).toString();
    statusEl.replaceChildren(openKnop(u, 'Open in DossierFrankrijk'), h('p', { class: 'hulp' }, 'Rechtstreeks klaarzetten lukte niet. Deze knop opent DossierFrankrijk met de berekening erin.'));
  } finally {
    knop.disabled = false;
  }
}

function bewaardLijst() { try { return JSON.parse(localStorage.getItem(BEWAARD) || '[]'); } catch { return []; } }
function bewaarSnapshot(g, res, jaar) {
  const lijst = bewaardLijst();
  lijst.unshift({ datum: new Date().toISOString(), insee: g.insee, naam: g.naam, jaar, totaal: res.totaal, rc: staat.rc, vl: staat.vl, situatie: staat.situatie });
  try { localStorage.setItem(BEWAARD, JSON.stringify(lijst.slice(0, 5))); } catch { /* niets */ }
}

function renderBewaard(el) {
  const lijst = bewaardLijst();
  el.replaceChildren();
  if (!lijst.length) return;
  const ul = h('ul', { class: 'bewaard' });
  lijst.forEach((b, i) => {
    ul.append(h('li', {}, `${new Date(b.datum).toLocaleDateString('nl-NL')}: ${b.naam}, ${euro(b.totaal)} (tarieven ${b.jaar})`,
      h('button', { type: 'button', 'data-open': String(i) }, 'Open'), h('button', { type: 'button', 'data-weg': String(i) }, 'Verwijder')));
  });
  el.append(h('p', { class: 'klein-print' }, 'Bewaard op dit toestel:'), ul);
  ul.addEventListener('click', async (e) => {
    const open = e.target.getAttribute('data-open'), weg = e.target.getAttribute('data-weg');
    if (weg !== null) { const l = bewaardLijst(); l.splice(Number(weg), 1); try { localStorage.setItem(BEWAARD, JSON.stringify(l)); } catch { /* niets */ } renderBewaard(el); }
    if (open !== null) {
      const b = bewaardLijst()[Number(open)];
      if (!b) return;
      const lijst2 = await laadIndex();
      const gem = lijst2.find((x) => x[0] === b.insee);
      if (gem) await kies(gem);
      $('rc').value = b.rc != null ? formatGetal(b.rc) : ''; $('vl').value = b.vl != null ? formatGetal(b.vl) : '';
      const radio = document.querySelector(`input[name=situatie][value=${b.situatie}]`); if (radio) radio.checked = true;
      leesVelden(); bewaarInvoer(); render();
    }
  });
}

function renderVergelijk(res, jaarVerschil) {
  if (staat.aanslag === null) return null;
  const v = vergelijk(res, staat.aanslag, { jaarVerschil });
  if (!v) return null;
  const doos = h('div', { class: 'blok vergelijk' }, h('h3', {}, 'Vergelijking met je aanslag'));
  if (v.uitkomst === 'gelijk') {
    doos.append(h('p', { class: 'kop-uitkomst' }, `Jouw aanslag (${euro(staat.aanslag)}) komt overeen met de raming (${euro(res.totaal)}).`));
    return doos;
  }
  const abs = euro(Math.abs(v.verschil));
  const pct = v.pct !== null ? ` (${new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 0 }).format(Math.abs(v.pct))} procent)` : '';
  doos.append(h('p', { class: 'kop-uitkomst' }, `Jouw aanslag is ${abs}${pct} ${v.verschil > 0 ? 'hoger' : 'lager'} dan de raming van ${euro(res.totaal)}.`));
  const tekst = {
    jaar: 'De tarieven in deze tool zijn die van het laatste gepubliceerde jaar; je aanslag gebruikt de tarieven van dit jaar. Gemeenten stemmen hun tarief vóór 15 april.',
    regel_ontbreekt: 'Een of meer regels konden niet worden meegeteld (zie de tabel). Dat verklaart een deel van het verschil.',
    beheerskosten: 'De beheerskosten (frais de gestion) zijn niet meegeteld en staan wel op je aanslag.',
    grond_bijgebouw: 'Een afwijkende grondslag: grond bij het huis (taxe foncière non bâti) of bijgebouwen met een eigen waarde staan niet in deze berekening.',
    vrijstelling: 'Een vrijstelling of ontheffing kan op je aanslag zijn toegepast, bijvoorbeeld een tijdelijke vrijstelling of ontheffing van de opslag. Dan is een lagere aanslag terecht.',
    fout: 'Een fout in de aanslag. Dat komt voor, maar kijk eerst naar de andere oorzaken.',
  };
  doos.append(h('p', {}, 'Waarschijnlijke oorzaken, in deze volgorde:'), h('ol', {}, v.oorzaken.map((o) => h('li', {}, tekst[o]))));
  if (v.briefhulp) {
    doos.append(h('p', {}, 'Het verschil is groot en komt niet uit de tarieven. ', peil && peil.bezwaar ? `Tegen een aanslag taxe foncière of taxe d'habitation kun je bezwaar maken, ${peil.bezwaar.weergave}. ` : '', h('a', { href: BRIEFHULP_URL, target: '_blank', rel: 'noopener' }, 'Briefhulp FR helpt je met de brief'), '. Twijfel je over de grondslag, vraag het dan aan het centre des impôts fonciers van de gemeente.'));
  }
  return doos;
}

function renderUitkomst(g) {
  const jaar = nieuwsteJaar(g);
  const inv = { rc: staat.rc, vl: staat.vl, situatie: staat.situatie, tarief: tariefVan(g.jaren[jaar]), frais: peil ? peil.frais : null, factor: peil ? peil.factor : null, verhuur: staat.verhuur };
  const res = bereken(inv);
  const wrap = h('div', {});
  const kv = staat.kommaVraag;
  if (kv) {
    const th = res.lijnen.find((l) => l.id === 'th');
    const tegeringVeld = res.totaal < 10 || res.grondslag.rc === null || (kv.id === 'vl' && th && th.status === 'berekend' && th.bedrag < 10);
    if (tegeringVeld) {
      const ja = h('button', { type: 'button', class: 'btn vol' }, `Ja, ${euro(kv.getal)}`);
      ja.addEventListener('click', () => { $(kv.id).value = formatGetal(kv.getal); leesVelden(); bewaarInvoer(); render(); });
      const nee = h('button', { type: 'button', class: 'tekstlink' }, `Nee, ik bedoel ${formatGetal(leesGetal(kv.ruw))} euro`);
      nee.addEventListener('click', () => { staat.kommaNee = kv.ruw; leesVelden(); render(); });
      wrap.append(h('h2', {}, `Bedoel je ${euro(kv.getal)}?`),
        h('p', {}, `Je typte "${kv.ruw}". Met een komma leest de tool dat als ${formatGetal(leesGetal(kv.ruw))} euro, en dan blijft de uitkomst onder de € 10. Meestal bedoel je dan ${euro(kv.getal)}, met de komma als scheiding van de duizendtallen.`),
        h('div', { class: 'knoppen' }, ja), h('p', { class: 'links' }, nee));
      return wrap;
    }
  }
  const heeftGrond = res.grondslag.rc !== null;
  wrap.append(h('h2', {}, heeftGrond ? `Ongeveer ${euro(res.totaal)} per jaar` : `Tarieven in ${g.naam}, ${jaar}`));
  wrap.append(h('div', { class: 'jaarnoot' },
    h('span', {}, 'Raming met de tarieven van '), fr(String(jaar)),
    `, het laatste jaar dat de Franse belastingdienst heeft gepubliceerd. Jouw aanslag ${jaar + 1} gebruikt de tarieven van ${jaar + 1}; die staan op de aanslag zelf en kunnen afwijken.`,
    res.frais.geteld ? '' : ' Beheerskosten zijn nog niet meegeteld.'));
  const fp = peil && peil.factorPercentage != null ? new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 }).format(peil.factorPercentage) : null;
  if (res.grondslag.afgeleid === 'vl') wrap.append(h('p', { class: 'hulp' }, `Je vulde alleen het revenu cadastral in. De valeur locative is daaruit afgeleid (het revenu cadastral is ${fp} % van de valeur locative, Peil). Staat op je aanslag taxe d'habitation een ander bedrag, vul dat dan in via "Ik heb alleen mijn aanslag taxe d'habitation".`));
  if (res.grondslag.afgeleid === 'rc') wrap.append(h('p', { class: 'hulp' }, `Je vulde alleen de valeur locative in. Het revenu cadastral is ${fp} % daarvan (Peil); dat is hier gebruikt voor de taxe foncière en de TEOM.`));
  if (staat.situatie === 'tweede' && res.grondslag.vl === null && res.grondslag.rc !== null) wrap.append(h('p', { class: 'melding' }, 'Zonder de verhouding tussen revenu cadastral en valeur locative uit Peil kan de tool de taxe d\'habitation niet afleiden. Vul de valeur locative van je aanslag taxe d\'habitation in.'));

  if (!heeftGrond) { wrap.append(renderTarieven(g).querySelector('.blok')); return wrap; }

  const tabel = h('table', { class: 'rekentabel' },
    h('caption', { class: 'sr-only', style: 'position:absolute;left:-9999px' }, 'Lokale belastingen per jaar'),
    h('tbody', {}, lijnRijen(res, g, jaar),
      h('tr', { class: 'totaal' }, h('th', { scope: 'row' }, 'Totaal per jaar'), h('td', {}, euro(res.totaal)))));
  wrap.append(tabel, h('p', { class: 'maand' }, `Reserveer ongeveer ${euro(res.perMaand)} per maand`), h('p', { class: 'afronding' }, 'Per regel afgerond op hele euro\'s, zoals op de aanslag. Het bedrag op je aanslag kan daardoor enkele euro\'s afwijken.'));
  if (res.onvolledig) wrap.append(h('p', { class: 'melding' }, 'Let op: een of meer regels zijn niet meegeteld. Het totaal is dus te laag.'));

  // Wat verandert er?
  const jaren = Object.keys(g.jaren).map(Number).sort((a, b) => a - b);
  const reeksVeld = staat.situatie === 'tweede' ? 3 : 0;
  const reeksNaam = staat.situatie === 'tweede' ? 'taxe d\'habitation' : 'taxe foncière';
  const verandert = h('div', { class: 'blok' }, h('h3', {}, 'Wat verandert er?'));
  if (peil && peil.herwaardering) {
    const hw = peil.herwaardering;
    const volgend = hw.volgend && hw.volgend.datum ? ` Het cijfer voor ${new Date(hw.volgend.datum).getFullYear()} volgt half december ${new Date(hw.volgend.datum).getFullYear() - 1}.` : '';
    verandert.append(h('p', {}, fr('Grondslag: '), `de cadastrale waarde stijgt elk jaar mee met de inflatie. In ${hw.jaar} met ${new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 }).format(hw.procent)} procent (Peil, vastgesteld).${volgend}`));
  } else {
    verandert.append(h('p', {}, fr('Grondslag: '), 'de cadastrale waarde stijgt elk jaar mee met de inflatie. Het cijfer voor dit jaar staat nog niet vast in Peil, daarom noemt de tool geen percentage.'));
  }
  verandert.append(h('p', {}, fr(`Tarief ${reeksNaam} in ${g.naam}`), ', de laatste jaren:'));
  verandert.append(h('ul', { class: 'reeks' }, jaren.map((j) => h('li', { class: j === jaar ? 'nu' : null }, String(j), h('b', {}, g.jaren[j][reeksVeld] != null ? new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(g.jaren[j][reeksVeld]) : 'geen')))));
  const zinnen = [];
  if (jaren.length > 1) {
    const vorig = jaren[jaren.length - 2];
    const d = verschilTussenJaren(inv, tariefVan(g.jaren[vorig]), tariefVan(g.jaren[jaar]));
    zinnen.push(Math.abs(d.verschil) < 0.5 ? `Voor dit huis is het totaal met de tarieven van ${jaar} gelijk aan dat met de tarieven van ${vorig}.` : `Voor dit huis: ${euro(Math.abs(d.verschil))} ${d.verschil > 0 ? 'meer' : 'minder'} dan met de tarieven van ${vorig}.`);
    if (staat.situatie === 'tweede') {
      const eerste = jaren.find((j) => g.jaren[j][5] != null);
      if (eerste !== undefined && eerste > jaren[0]) zinnen.push(`De opslag van ${new Intl.NumberFormat('nl-NL').format(g.jaren[eerste][5])} procent geldt sinds ${eerste}; in ${eerste - 1} was er geen opslag.`);
      else if (eerste === undefined && jaren.length) zinnen.push('In deze jaren heeft de gemeente geen opslag geheven.');
    }
    const tf0 = g.jaren[vorig][0], tf1 = g.jaren[jaar][0];
    if (tf0 != null && tf1 != null) zinnen.push(tf0 === tf1 ? `Het tarief taxe foncière bleef in ${jaar} gelijk.` : `Het tarief taxe foncière ging in ${jaar} van ${procent(tf0)} naar ${procent(tf1)}.`);
  }
  zinnen.push('Jouw grondslag stijgt met de herwaardering; of het tarief stijgt beslist de gemeente vóór 15 april.');
  verandert.append(h('p', {}, zinnen.join(' ')));
  wrap.append(verandert);
  let jaarVerschil = null;
  if (jaren.length > 1) jaarVerschil = verschilTussenJaren(inv, tariefVan(g.jaren[jaren[jaren.length - 2]]), tariefVan(g.jaren[jaar])).verschil;

  const vg = renderVergelijk(res, jaarVerschil);
  if (vg) wrap.append(vg);

  // Wat de tool niet weet
  const niet = h('ul', { class: 'niet-lijst' },
    h('li', {}, 'Of je cadastrale waarde klopt. Controle via ', fr('Gérer mes biens immobiliers'), ' op impots.gouv.fr, of bij het centre des impôts fonciers.'),
    h('li', {}, 'Ontheffing van de opslag (werk, verblijf in een zorginstelling, andere reden buiten je wil). Uitleg en voorwaarden: ', h('a', { href: SERVICE_PUBLIC_TH, target: '_blank', rel: 'noopener' }, 'service-public.fr'), '.'),
    h('li', {}, 'Grond bij het huis (taxe foncière non bâti) en bijgebouwen met een eigen waarde.'),
    h('li', {}, 'Bezit via een SCI of andere vennootschap: vraag dat aan de notaris of een expert-comptable.'));
  if (staat.situatie === 'leeg') niet.append(h('li', { class: 'sit' }, fr('Leegstand: '), 'voor een woning die leeg en niet gemeubileerd is kan een taxe sur les logements vacants of een taxe d\'habitation op leegstand gelden, afhankelijk van de gemeente en van feiten die deze tool niet kan toetsen. Navraag bij het centre des impôts of de notaris.'));
  if (staat.situatie === 'hoofdverblijf') niet.append(h('li', { class: 'sit' }, fr('Hoofdverblijf: '), 'vrijstellingen en kortingen voor ouderen en lage inkomens op de taxe foncière hangen af van je inkomen en leeftijd en zijn niet meegerekend.'));
  if (staat.verhuur) niet.append(h('li', { class: 'sit' }, fr('Verhuur: '), 'de TEOM kun je in principe doorberekenen aan een huurder. Voor een gîte, de toeristenbelasting (taxe de séjour) en de regels voor een meublé de tourisme verwijzen wij naar GîteKompas. Dat valt buiten deze berekening.'));
  const meer = h('button', { type: 'button', class: 'klap niet-meer', 'aria-expanded': 'false' }, 'Meer');
  meer.addEventListener('click', () => { const open = niet.classList.toggle('open'); meer.setAttribute('aria-expanded', String(open)); meer.textContent = open ? 'Minder' : 'Meer'; meldHoogte(); });
  wrap.append(h('div', { class: 'blok' }, h('h3', {}, 'Wat deze tool niet weet'), h('p', { class: 'niet-kort' }, 'Of je cadastrale waarde klopt, ontheffing van de opslag, grond bij het huis. ', meer), niet));

  const meerLezen = [h('a', { href: TAXE_FONCIERE_URL, target: '_blank', rel: 'noopener' }, 'Meer over de taxe foncière')];
  if (staat.situatie !== 'hoofdverblijf') meerLezen.push(' · ', h('a', { href: TAXE_DHABITATION_URL, target: '_blank', rel: 'noopener' }, 'Meer over de taxe d\'habitation op een tweede woning'));
  wrap.append(h('p', { class: 'links' }, ...meerLezen));

  // Knoppen: één primaire actie (Opslaan in DossierFrankrijk), in één stap; daaronder de rest.
  const status = h('p', { class: 'status-regel', role: 'status' });
  const bewaardEl = h('div', {});
  const dossierStatus = h('div', { class: 'dossier-status', role: 'status' });
  const dossierKnop = h('button', { type: 'button', class: 'btn vol' }, 'Opslaan in DossierFrankrijk');
  dossierKnop.addEventListener('click', () => naarDossier(dossierKnop, dossierStatus, g, res, jaar, inv));
  const klopt = h('button', { type: 'button', class: 'btn' }, 'Klopt mijn aanslag niet?');
  klopt.addEventListener('click', () => { schakel('aanslag-knop', 'aanslag-blok', true); $('aanslag').focus(); $('aanslag').scrollIntoView({ block: 'center' }); });
  const datums = h('a', { class: 'btn', href: KALENDER_URL, target: '_blank', rel: 'noopener' }, 'Wanneer moet ik betalen?');
  const bewaarLink = h('button', { type: 'button', class: 'tekstlink' }, 'Bewaar op dit toestel');
  bewaarLink.addEventListener('click', () => { bewaarSnapshot(g, res, jaar); status.className = 'status-regel'; status.textContent = 'Bewaard op dit toestel. Alleen jij ziet dit, het gaat niet naar een server.'; renderBewaard(bewaardEl); });
  wrap.append(h('div', { class: 'knoppen' }, dossierKnop, dossierStatus, klopt, datums), h('p', { class: 'links' }, bewaarLink), status, bewaardEl);
  renderBewaard(bewaardEl);

  wrap.append(stempel(jaar));
  return wrap;
}

function stempel(jaar) {
  const el = h('div', { class: 'stempel' });
  const tekst = h('span', {}, 'Bron tarieven: ', h('a', { href: 'https://data.economie.gouv.fr/explore/dataset/fiscalite-locale-des-particuliers/', target: '_blank', rel: 'noopener' }, 'DGFiP, Fiscalité locale des particuliers'), `, Licence Ouverte 2.0, jaar ${jaar}. Gerekend met Peil (dagelijks gecontroleerd tegen de officiële bronnen), versie ${peil.versie}, stand ${standNl(peil.stand)}.`);
  el.append(tekst);
  const s = document.createElement('span');
  s.innerHTML = stempelHtml(peil.stand, peil.versie); // eigen vaste HTML uit peil.js, geen invoer van gebruikers
  el.append(s);
  return el;
}

function render() {
  if (!peil) return;
  uit.replaceChildren();
  if (!staat.gemeente) {
    uit.append(h('h2', {}, 'Wat je hier krijgt'), h('p', { class: 'leeg-bericht' }, 'Kies links je gemeente. Je ziet dan meteen de tarieven en of er een opslag op tweede woningen geldt. Met één getal van je aanslag, het revenu cadastral, rekent de tool daarna uit wat je per jaar betaalt aan taxe foncière, huisvuilbelasting en taxe d\'habitation.'));
  } else {
    uit.append(renderUitkomst(staat.gemeente));
  }
  meldHoogte();
}

/* ---------- Inbedding: hoogte doorgeven aan de pagina eromheen (iframe) ---------- */
let laatsteHoogte = 0;
function meldHoogte() {
  if (window.parent === window) return;
  const hoogte = Math.ceil(document.documentElement.getBoundingClientRect().height);
  if (hoogte === laatsteHoogte) return;
  laatsteHoogte = hoogte;
  try { window.parent.postMessage({ type: 'lokale-belastingen:hoogte', hoogte }, '*'); } catch { /* niets */ }
  try { window.parent.postMessage({ type: 'if-iframe-height', height: hoogte }, '*'); } catch { /* niets */ }
}
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(meldHoogte).observe(document.body);
window.addEventListener('load', meldHoogte);

/* ---------- Start ---------- */
async function start() {
  try { peil = leesPeil(await laadJson('peil/waarden.json')); } catch { peil = leesPeil({ parameters: [], rekenregels: [], duidingsregels: [], stand: null, peilVersie: null }); }
  const opgeslagen = leesInvoer();
  if (peil.factorPercentage != null) $('factor-tekst').textContent = ` Het is ${new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 }).format(peil.factorPercentage)} % van de valeur locative.`;
  const url = { insee: params.get('insee'), postcode: params.get('postcode') };
  if (opgeslagen) {
    $('rc').value = opgeslagen.rc || ''; $('vl').value = opgeslagen.vl || ''; $('aanslag').value = opgeslagen.aanslag || '';
    if (opgeslagen.situatie) { const r = document.querySelector(`input[name=situatie][value=${opgeslagen.situatie}]`); if (r) r.checked = true; }
    $('verhuur').checked = !!opgeslagen.verhuur;
    if ($('vl').value) schakel('vl-knop', 'vl-blok', true);
    if ($('aanslag').value) schakel('aanslag-knop', 'aanslag-blok', true);
  }
  leesVelden();
  render();
  // Voorinvullen: ?insee= en ?postcode= gaan voor op een eerder bewaard adres.
  try {
    let gedaan = false;
    if (url.insee || url.postcode || (opgeslagen && opgeslagen.insee)) {
      const lijst = await laadIndex();
      if (url.insee) {
        const g = lijst.find((x) => x[0] === url.insee);
        if (g) { await kies(g); gedaan = true; }
      }
      if (!gedaan && url.postcode) {
        const pc = url.postcode.replace(/\s/g, '');
        const m = gemeentenMetPostcode(lijst, pc);
        gemInput.value = pc;
        if (m.length === 1) { await kies(m[0], pc); gedaan = true; }
        else if (m.length > 1) {
          // Meerdere gemeenten met deze postcode: de gebruiker kiest, de tool neemt niet stil de eerste.
          treffers = m; toonLijst(m, `Er zijn ${m.length} gemeenten met postcode ${pc}. Kies de uwe.`); gedaan = true;
        } else { zoekNu(); gedaan = true; }
      }
      if (!gedaan && opgeslagen && opgeslagen.insee) {
        const g = lijst.find((x) => x[0] === opgeslagen.insee);
        if (g) await kies(g);
      }
    }
  } catch { /* geen voorinvulling bij een fout; de gebruiker zoekt zelf */ }
}
start();
