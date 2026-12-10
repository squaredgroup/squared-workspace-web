import { h, button, field, input, select, textarea, pageHeader, emptyState, errorMessage } from '../ui.js';
import { confirmDialog, downloadBlob, hasAny, scope } from './components.js';
import { modal } from './operation-kit.js';
import { openPDF, drawPDFPage } from '../pdf-reader.js';
import { LocalVault } from './offline-vault.js';

const pressure = (text, role = 'status') => h('p', { role, text, class: 'sq-inline-notice' });
const section = (title, ...children) => h('section', { class: 'native-panel stack' }, h('h2', { text: title }), ...children);
const normalized = text => String(text).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr');

export function renderProduction() {
  const title = input('', { maxLength: 180, placeholder: 'Titre du document' });
  const body = textarea('', { rows: 11, maxLength: 100000 });
  const vault = new LocalVault(), actor = scope(), draftKey = 'production-a4-draft-v1';
  const draftFeedback = h('div', { role: 'status' });
  const save = button('Conserver le brouillon sur cet appareil', { iconName: 'check', onClick: async () => {
    try {
      await vault.put(draftKey, { title: title.value, body: body.value });
      if (actor === scope()) draftFeedback.textContent = 'Brouillon chiffré enregistré.';
    } catch (error) { if (actor === scope()) draftFeedback.replaceChildren(pressure(errorMessage(error), 'alert')); }
  } });
  const retrieve = button('Reprendre le brouillon', { iconName: 'sync', onClick: async () => {
    try {
      const draft = await vault.get(draftKey);
      if (actor !== scope()) return;
      if (!draft) { draftFeedback.textContent = 'Aucun brouillon enregistré dans ce navigateur.'; return; }
      if ((title.value || body.value) && (title.value !== draft.title || body.value !== draft.body)
        && !await confirmDialog({ title: 'Reprendre le brouillon enregistré ?', message: 'Le brouillon remplacera le texte actuellement saisi dans l’éditeur.', label: 'Reprendre' })) return;
      if (actor !== scope()) return;
      title.value = draft.title; body.value = draft.body;
      validate();
      draftFeedback.textContent = 'Brouillon chargé.';
    } catch (error) { if (actor === scope()) draftFeedback.replaceChildren(pressure(errorMessage(error), 'alert')); }
  } });
  const template = select('', [{ value: '', label: 'Choisir un modèle' }, { value: 'minutes', label: 'Compte rendu' },
    { value: 'proposal', label: 'Proposition' }, { value: 'report', label: 'Rapport de projet' }]);
  const blocks = { minutes: '# Contexte\n\n# Décisions\n\n# Actions et échéances',
    proposal: '# Objectifs\n\n# Périmètre et livrables\n\n# Calendrier\n\n# Budget',
    report: '# Synthèse\n\n# Avancement\n\n# Risques\n\n# Prochaines étapes' };
  const preview = button('Prévisualiser le document A4', { iconName: 'document', kind: 'primary', onClick: () => {
    if (!title.value.trim() || !body.value.trim()) return;
    const paper = h('article', { class: 'squad-collaboration-print' },
      h('header', {}, h('div', {}, h('small', { text: 'SQUAD' }), h('h1', { text: title.value.trim() }))),
      ...body.value.split(/\r?\n/).filter(Boolean).map(line => line.startsWith('# ')
        ? h('h2', { text: line.slice(2) }) : h('p', { text: line })));
    modal({ title: 'Aperçu A4', content: paper, wide: true, className: 'squad-collaboration-preview',
      actions: [{ label: 'Imprimer ou enregistrer en PDF', kind: 'primary', icon: 'document', onClick: () => window.print() }] });
  } });
  const validate = () => {
    preview.disabled = !(title.value.trim() && body.value.trim());
    save.disabled = !(title.value.trim() || body.value.trim());
  };
  validate();
  for (const control of [title, body]) control.addEventListener('input', validate);
  template.addEventListener('change', () => {
    if (blocks[template.value]) body.value = [body.value, blocks[template.value]].filter(Boolean).join('\n\n');
    template.value = ''; validate();
  });
  return h('div', { class: 'sq-pane stack' },
    pageHeader({ eyebrow: 'Fichiers', title: 'Atelier de production', subtitle: 'Composez un document A4 et préparez vos images sur cet appareil.' }),
    section('Document A4', field('Titre', title), field('Insérer un modèle', template),
      field('Texte', body, 'Utilisez # suivi d’une espace pour écrire un intertitre.'),
      h('div', { class: 'sq-operation-actions' }, preview, save, retrieve), draftFeedback), imageStudio());
}

function imageStudio() {
  const inputFile = h('input', { type: 'file', accept: 'image/*', multiple: true });
  const size = input(1920, { type: 'number', min: 128, max: 4096, step: 1 });
  const square = h('input', { type: 'checkbox' });
  const format = select('image/jpeg', [{ value: 'image/jpeg', label: 'JPEG' }, { value: 'image/png', label: 'PNG' }]);
  const result = h('div', { class: 'stack', 'aria-live': 'polite' });
  const start = button('Préparer les images', { iconName: 'image', onClick: prepare });
  async function prepare() {
    const files = [...inputFile.files], limit = Number(size.value), mime = format.value, crop = square.checked;
    if (!files.length || files.length > 30 || !size.reportValidity()) {
      result.replaceChildren(pressure('Choisissez entre 1 et 30 images et renseignez leur taille maximale.', 'alert'));
      return;
    }
    start.disabled = true;
    result.replaceChildren();
    const actor = scope();
    try {
      for (const file of files) {
        if (scope() !== actor || !result.isConnected) break;
        try {
          if (file.size > 40 * 1024 * 1024) throw Error('Image de plus de 40 Mo.');
          const bitmap = await createImageBitmap(file);
          const canvas = h('canvas');
          try {
            const side = Math.min(bitmap.width, bitmap.height);
            const width = crop ? side : bitmap.width, height = crop ? side : bitmap.height;
            const scale = Math.min(1, limit / Math.max(width, height));
            canvas.width = Math.max(1, Math.round(width * scale));
            canvas.height = Math.max(1, Math.round(height * scale));
            const context = canvas.getContext('2d', { alpha: mime === 'image/png' });
            if (!context) throw Error('Le traitement graphique du navigateur est indisponible.');
            if (mime === 'image/jpeg') { context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); }
            context.drawImage(bitmap, (bitmap.width - width) / 2, (bitmap.height - height) / 2,
              width, height, 0, 0, canvas.width, canvas.height);
            const output = await new Promise(resolve => canvas.toBlob(resolve, mime, 0.88));
            if (!output) throw Error('L’image n’a pas pu être exportée.');
            const filename = file.name.replace(/\.[^.]+$/, '') + (mime === 'image/png' ? '.png' : '.jpg');
            result.append(button('Télécharger ' + filename, { iconName: 'download', onClick: () => downloadBlob(output, filename) }));
          } finally { bitmap.close(); canvas.width = canvas.height = 0; }
        } catch (error) { result.append(pressure(file.name + ' · ' + errorMessage(error), 'alert')); }
      }
    } finally { start.disabled = false; }
  }
  return section('Images', field('Choisir les images', inputFile), field('Côté maximal en pixels', size),
    field('Recadrage carré centré', square), field('Format de sortie', format), start, result);
}

export function renderDocumentAnalysis() {
  const actor = scope();
  const file = h('input', { type: 'file', accept: '.pdf,.txt,application/pdf,text/plain' });
  const search = input('', { type: 'search', placeholder: 'Mot ou référence à repérer' });
  const source = textarea('', { rows: 8, maxLength: 100000 });
  const feedback = h('div', { role: 'status' });
  const results = h('div', { class: 'stack' });
  let pages = [], uri = null, generation = 0;
  const inspect = async () => {
    const selected = file.files?.[0], token = ++generation;
    pages = []; uri = null; source.value = ''; draw();
    feedback.textContent = '';
    if (!selected) return;
    feedback.textContent = 'Lecture locale…';
    try {
      if (selected.size > 30 * 1024 * 1024) throw Error('Choisissez un PDF ou un texte de 30 Mo maximum.');
      const local = [];
      let limited = false, size = 0;
      if (selected.type === 'application/pdf' || /\.pdf$/i.test(selected.name)) {
        const pdf = await openPDF(selected);
        try {
          limited = pdf.document.numPages > 100;
          for (let number = 1; number <= Math.min(100, pdf.document.numPages); number++) {
            if (token !== generation || actor !== scope() || !file.isConnected) return;
            const page = await pdf.document.getPage(number);
            const content = await page.getTextContent();
            const text = content.items.map(item => (item.str || '') + (item.hasEOL ? '\n' : ' ')).join('').trim();
            page.cleanup();
            if (text) local.push({ number, text: text.slice(0, 100000 - size) });
            size += text.length;
            if (size >= 100000) { limited = true; break; }
          }
        } finally { await pdf.destroy(); }
      } else {
        const text = await selected.text();
        limited = text.length > 100000;
        if (text.trim()) local.push({ number: null, text: text.slice(0, 100000) });
      }
      if (token !== generation || actor !== scope()) return;
      uri = selected;
      pages = local;
      feedback.textContent = pages.length ? ('Texte extrait sur cet appareil.' + (limited ? ' Lecture partielle.' : ''))
        : 'Aucun texte lisible. Pour une image ou un PDF numérisé, utilisez la reconnaissance locale sur Squad Mac.';
      source.value = pages.map(page => page.text).join('\n\n');
      draw();
    } catch (error) {
      if (token === generation && actor === scope()) feedback.replaceChildren(pressure(errorMessage(error), 'alert'));
    }
  };
  const draw = () => {
    const term = normalized(search.value.trim());
    results.replaceChildren();
    if (!term) return;
    const found = pages.filter(page => normalized(page.text).includes(term));
    if (!found.length) { results.append(emptyState('Aucun passage correspondant')); return; }
    for (const page of found.slice(0, 30)) {
      const start = Math.max(0, normalized(page.text).indexOf(term) - 48);
      results.append(section(page.number ? 'Page ' + page.number : 'Texte',
        h('p', { text: page.text.slice(start, start + 220) }),
        page.number && uri ? button('Ouvrir cette page', { iconName: 'document', onClick: () => previewPage(uri, page.number) }) : null));
    }
    if (found.length > 30) results.append(pressure('Affinez la recherche pour voir d’autres passages.'));
  };
  source.addEventListener('input', () => { pages = [{ number: null, text: source.value }]; draw(); });
  search.addEventListener('input', draw);
  file.addEventListener('change', inspect);
  return h('div', { class: 'sq-pane stack' }, pageHeader({ eyebrow: 'Fichiers', title: 'Analyse locale',
    subtitle: 'Recherchez dans un PDF ou un texte sur cet appareil et préparez une tâche à relire.' }),
    section('Source à analyser', field('Choisir un PDF ou un texte', file), feedback,
      field('Texte à relire', source), field('Rechercher un passage', search),
      hasAny('manageTasks') ? button('Préparer une tâche', { iconName: 'check', onClick: async () => {
        const text = source.value.trim();
        if (!text) { feedback.textContent = 'Ajoutez un texte ou lisez un fichier.'; return; }
        const { editRecord } = await import('../focus-records.js');
        if (actor !== scope()) return;
        editRecord('tasks', null, async () => {}, { title: 'Examiner ' + (uri?.name || 'le document'), description: text.slice(0, 4000) });
      } }) : null), results);
}

async function previewPage(file, number) {
  const controller = new AbortController();
  const content = h('div', { class: 'stack' }, pressure('Chargement de la page…'));
  modal({ title: 'Page ' + number, content, wide: true, onClose: () => controller.abort() });
  try {
    const pdf = await openPDF(file);
    try {
      if (controller.signal.aborted) return;
      const canvas = h('canvas', { role: 'img', 'aria-label': 'Aperçu de la page ' + number });
      await drawPDFPage(pdf.document, number, canvas, Math.min(660, window.innerWidth - 64), controller.signal);
      if (!controller.signal.aborted) content.replaceChildren(canvas);
    } finally { await pdf.destroy(); }
  } catch (error) { if (!controller.signal.aborted) content.replaceChildren(pressure(errorMessage(error), 'alert')); }
}
