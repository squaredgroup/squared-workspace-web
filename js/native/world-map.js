import { state } from '../store.js';
import { canAccessSection } from '../config.js';
import { h, icon, button, field, select, pageHeader, emptyState } from '../ui.js';
import { listSpecialized } from '../api.js';
import { normalize, valueOf, titleOf, parentOf } from '../focus-model.js';
import { openRecord } from '../focus-records.js';
import { dataTable } from './components.js';
import { openSupplier } from './record-links.js';

const atlasURL = new URL('../../assets/workspace-world-atlas.json', import.meta.url);
const pitch = Math.sqrt(3) / 2;
const countryNames = new Intl.DisplayNames('fr', { type: 'region' });
const label = code => code === 'missing' ? 'Sans localisation' : code === 'unspecified' ? 'Pays à préciser' : countryNames.of(code) || code;
const domains = { clients: 'Clients', projects: 'Projets', missions: 'Missions', tasks: 'Tâches',
  events: 'Événements', documents: 'Fichiers', deliverables: 'Livrables', contracts: 'Contrats',
  validations: 'Validations', suppliers: 'Fournisseurs', businessUnits: 'Pôles et entités' };
const rows = key => state.workspace?.[key] || [];
let atlasPromise;
function loadAtlas() {
  atlasPromise ||= fetch(atlasURL).then(response => {
    if (!response.ok) throw Error('Le fond cartographique n’est pas accessible.');
    return response.json();
  }).catch(error => { atlasPromise = null; throw error; });
  return atlasPromise;
}
function contains(polygon, x, y) {
  const [left, bottom, right, top] = polygon.bounds;
  if (x < left || x > right || y < bottom || y > top) return false;
  let inside = false;
  for (const ring of polygon.rings) {
    for (let b = 0, a = ring.length - 2; b < ring.length; a = b, b += 2) {
      const ax = ring[a], ay = ring[a + 1], bx = ring[b], by = ring[b + 1];
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
    }
  }
  return inside;
}
function locationOf(row) {
  const value = valueOf(row, 'mapLocation');
  if (value && typeof value === 'object' && typeof value.latitude === 'number' && typeof value.longitude === 'number'
      && Math.abs(value.latitude) <= 90 && Math.abs(value.longitude) <= 180) return value;
  return null;
}
function entries(atlas, suppliers) {
  const excluded = new Set((state.workspace?.intelligence?.archivedEntityIDs || []).map(id => id.toLowerCase()));
  const active = row => row.id && !excluded.has(row.id.toLowerCase()) && !['archived', 'deleted'].includes(row.status);
  const clients = new Map((canAccessSection('clients', state.user) ? rows('clients') : []).filter(active).map(row => [row.id, row]));
  const projects = new Map(rows('projects').filter(active).map(row => [row.id, row]));
  const eventDetails = new Map((state.workspace?.enterprise?.eventDetails || []).map(row => [row.eventID, row]));
  const address = (row, project = null, client = null) => {
    const own = locationOf(row);
    const inherited = locationOf(project) || locationOf(client);
    const declared = valueOf(row, 'countryCode') || valueOf(project, 'countryCode') || valueOf(client, 'countryCode');
    return { point: own || inherited, address: (own || inherited)?.address || valueOf(row, 'address') || '',
      declared, source: !own && inherited ? titleOf(locationOf(project) ? project : client) : '' };
  };
  const lookup = (record, country) => {
    if (record.point) {
      const x = record.point.longitude * 1000, y = record.point.latitude * 1000;
      const match = Object.entries(atlas.countries).find(([key, value]) => key !== '--' && value.polygons.some(polygon => contains(polygon, x, y)));
      if (match) return match[0];
    }
    const declared = String(country || '').toUpperCase();
    return declared !== '--' && Object.hasOwn(atlas.countries, declared) ? declared : record.point || record.address ? 'unspecified' : 'missing';
  };
  return Object.keys(domains).flatMap(domain => {
    if (!canAccessSection(domain === 'events' ? 'planning' : domain, state.user)) return [];
    const dataset = domain === 'suppliers' ? suppliers : domain === 'businessUnits'
      ? state.workspace?.enterprise?.businessUnits || [] : rows(domain);
    return dataset.filter(active).map(row => {
      const details = domain === 'events' ? eventDetails.get(row.id) : null;
      const project = domain === 'projects' ? row : projects.get(details?.projectID || parentOf(row));
      const client = clients.get(valueOf(project, 'clientID', 'clientId'));
      const location = details && details.location ? address(details) : address(details || row, project, client);
      return { id: domain + ':' + row.id, row, title: titleOf(row), domain, ...location, country: lookup(location, location.declared) };
    });
  });
}
function hexagons(atlas) {
  const paths = {};
  const vertices = Array.from({ length: 6 }, (_, index) => {
    const angle = index * Math.PI / 3 - Math.PI / 2;
    return [.46 * Math.cos(angle), .46 * Math.sin(angle)];
  });
  for (const [code, country] of Object.entries(atlas.countries)) {
    const path = new Path2D();
    for (const cell of country.cells) {
      const row = Math.floor(cell / atlas.columns);
      const x = cell % atlas.columns + .5 + (row % 2) / 2;
      const y = row * pitch + .5;
      for (const [index, [dx, dy]] of vertices.entries()) {
        if (index === 0) path.moveTo(x + dx, y + dy);
        else path.lineTo(x + dx, y + dy);
      }
      path.closePath();
    }
    paths[code] = path;
  }
  return paths;
}
function open(entry) {
  if (entry.domain === 'suppliers') return openSupplier(entry.row.id);
  if (entry.domain === 'businessUnits') {
    return import('./record-links.js').then(({ openSpecializedRecord }) => openSpecializedRecord('business-units', entry.row.id));
  }
  return openRecord(entry.domain, entry.row.id);
}

export async function renderWorldMap() {
  const [atlas, supplierResult] = await Promise.all([loadAtlas(),
    (canAccessSection('suppliers', state.user) ? listSpecialized('suppliers') : Promise.resolve([]))
      .then(rows => ({ rows }), error => ({ rows: [], error }))]);
  const all = entries(atlas, supplierResult.rows), paths = hexagons(atlas);
  const root = h('div', { class: 'sq-pane stack squad-map' }, pageHeader({ eyebrow: 'Workspace', title: 'Carte générale',
    subtitle: 'Retrouvez les fiches accessibles par pays ou par région.' }));
  const search = h('input', { type: 'search', placeholder: 'Rechercher une fiche ou un pays…', 'aria-label': 'Rechercher sur la carte' });
  const layer = select('', [{ value: '', label: 'Toutes les catégories' }, ...Object.entries(domains).filter(([id]) => all.some(row => row.domain === id)).map(([value, label]) => ({ value, label }))]);
  const layout = h('div', { class: 'squad-atlas-layout' });
  const art = h('div', { class: 'squad-atlas-art' });
  const canvas = h('canvas', { width: atlas.columns * 8, height: Math.ceil(atlas.height * 8), 'aria-hidden': 'true' });
  const catalog = h('div', { class: 'squad-atlas-countries', 'aria-label': 'Pays et régions' });
  const detail = h('div', { class: 'stack', 'aria-live': 'polite' });
  const overview = button('Vue mondiale', { iconName: 'globe' });
  let selected = '';
  let filter = [];
  let totals = new Map();
  function paint() {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(8, 0, 0, 8, 0, 0);
    ctx.clearRect(0, 0, atlas.columns, atlas.height);
    const dark = document.documentElement.dataset.theme === 'dark';
    for (const [code, path] of Object.entries(paths)) {
      ctx.fillStyle = code === selected ? '#3675d3' : totals.has(code) ? (dark ? '#5179bd' : '#80a6e2') : (dark ? '#313740' : '#e1e4e9');
      ctx.fill(path);
      if (totals.has(code) && atlas.countries[code].cells.length < 3) {
        const [x, y] = atlas.countries[code].anchor;
        ctx.beginPath();
        ctx.arc(x, y, .97, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  function choose(code) { selected = code; draw(); }
  function draw() {
    const query = normalize(search.value);
    filter = all.filter(row => (!layer.value || row.domain === layer.value)
      && (!query || normalize([row.title, label(row.country), row.address, domains[row.domain]].join(' ')).includes(query)));
    totals = new Map();
    for (const row of filter) totals.set(row.country, (totals.get(row.country) || 0) + 1);
    if (selected && !totals.has(selected)) selected = '';
    const regions = [...totals].sort((a, b) => b[1] - a[1] || label(a[0]).localeCompare(label(b[0])));
    catalog.replaceChildren(overview, ...regions.map(([code, count]) => h('button', { type: 'button',
      class: 'squad-atlas-country', 'aria-pressed': String(selected === code), onClick: () => choose(code) },
      h('span', { text: label(code) }), h('strong', { text: count }))));
    overview.disabled = !selected;
    const items = (selected ? filter.filter(row => row.country === selected) : filter).sort((a, b) => a.title.localeCompare(b.title));
    detail.replaceChildren(h('h2', { text: selected ? label(selected) : 'Fiches de la sélection' }),
      items.length ? dataTable({ rows: items, name: 'workspace-atlas',
        columns: [{ id: 'title', label: 'Fiche' }, { id: 'domain', label: 'Catégorie', value: row => domains[row.domain] },
          { id: 'country', label: 'Pays ou région', value: row => label(row.country) },
          { id: 'address', label: 'Localisation', value: row => row.address || row.source || '—' }], onOpen: open })
        : emptyState('Aucune fiche correspondante', 'Modifiez les filtres pour retrouver vos fiches.', 'map'));
    paint();
  }
  canvas.addEventListener('click', event => {
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width * atlas.columns;
    const y = (event.clientY - rect.top) / rect.height * atlas.height;
    const nearest = [...totals.keys()].filter(code => atlas.countries[code]).map(code => {
      const [ax, ay] = atlas.countries[code].anchor;
      return [code, Math.hypot(ax - x, ay - y)];
    }).sort((a, b) => a[1] - b[1])[0];
    const row = Math.round((y - .5) / pitch);
    const column = Math.round(x - .5 - (row % 2) / 2);
    const cell = row * atlas.columns + column;
    const match = row >= 0 && column >= 0 && column < atlas.columns
      ? Object.entries(atlas.countries).find(([code, country]) => totals.has(code) && country.cells.includes(cell)) : null;
    if (match || nearest?.[1] < 2) choose(match?.[0] || nearest[0]);
  });
  overview.addEventListener('click', () => choose(''));
  search.addEventListener('input', draw);
  layer.addEventListener('change', draw);
  art.append(canvas);
  layout.append(art, catalog);
  root.append(h('div', { class: 'form-row' }, field('Rechercher', search), field('Catégorie', layer)),
    supplierResult.error ? h('p', { class: 'inline-error', text: 'Les fiches fournisseurs n’ont pas pu être chargées.' }) : null,
    layout, detail);
  draw();
  return root;
}
