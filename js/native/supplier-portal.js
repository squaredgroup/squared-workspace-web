import { state } from '../store.js';
import { uploadFile } from '../api.js';
import { h, button, input, select, field, textarea, pageHeader, errorMessage, toast, emptyState, formatDate } from '../ui.js';
import { call } from './api.js';
import { dataTable, scope } from './components.js';
import { lifecycle, modal } from './operation-kit.js';

const route = '/v1/workflows/supplier-portal';
const itemPath = id => route + '/' + encodeURIComponent(id);
const failure = error => h('p', { class: 'inline-error', role: 'alert', text: errorMessage(error) });
const states = { draft: 'Brouillon', active: 'En cours', completed: 'Terminée', closed: 'Clôturée', cancelled: 'Annulée' };

function command(previous, fields) {
  const key = JSON.stringify(fields);
  return previous?.key === key ? previous : { key, body: { ...fields, id: crypto.randomUUID() } };
}

export async function renderSupplierPortal() {
  const owner = scope();
  const body = h('div', { class: 'stack', 'aria-live': 'polite' });
  const root = h('div', { class: 'sq-pane stack' },
    pageHeader({ eyebrow: 'Espace partenaire', title: 'Missions partagées', subtitle: 'Consultez les demandes qui vous sont destinées et déposez vos réponses.' }),
    body);
  const drafts = new Map();
  lifecycle(root, () => drafts.clear());
  let items = [], cursor = '', busy = false;
  async function load(more = false) {
    if (busy) return;
    busy = true;
    body.setAttribute('aria-busy', 'true');
    try {
      const data = await call(route + (more && cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
      if (scope() !== owner) return;
      items = [...new Map([...(more ? items : []), ...(data.items || [])].map(row => [row.id, row])).values()];
      cursor = data.nextCursor || '';
      body.replaceChildren(dataTable({ rows: items, name: 'supplier-missions', empty: 'Aucune mission partagée',
        columns: [{ id: 'title', label: 'Dossier' }, { id: 'requestType', label: 'Nature' }, { id: 'state', label: 'État', value: row => states[row.state] || row.state },
          { id: 'dueAt', label: 'Échéance', value: row => row.dueAt ? formatDate(row.dueAt) : 'Non renseignée' }],
        onOpen: row => openSupplierThread(row, { drafts, onChanged: () => load() }) }));
      if (cursor) body.append(button('Charger la suite', { onClick: () => load(true) }));
    } catch (error) {
      if (scope() === owner) body.replaceChildren(failure(error), button('Réessayer', { onClick: () => load() }));
    } finally { busy = false; body.removeAttribute('aria-busy'); }
  }
  root.append(button('Actualiser', { iconName: 'sync', onClick: () => load() }));
  await load();
  return root;
}

export function openSupplierThread(record, { manage = false, drafts, onChanged = async () => {} } = {}) {
  const owner = scope(), path = itemPath(record.id), root = h('div', { class: 'stack' });
  const summary = h('div', { class: 'native-panel stack' });
  const log = h('div', { class: 'stack' });
  const feedback = h('div', { role: 'status' });
  const response = textarea('', { rows: 4, minLength: 5, maxLength: 10000, required: true });
  const picker = input('', { type: 'file' });
  const retained = drafts?.get(record.id);
  response.value = retained?.text || '';
  let draftFile = retained?.file || null;
  const fileLabel = h('p', { role: 'status' });
  const remove = button('Retirer la pièce jointe', { iconName: 'close', onClick: () => {
    picker.value = ''; draftFile = artifact = attachedSource = null; showFile();
  } });
  function showFile() {
    fileLabel.textContent = draftFile?.name || '';
    remove.hidden = !draftFile;
  }
  picker.addEventListener('change', () => {
    draftFile = picker.files?.[0] || draftFile;
    showFile();
  });
  showFile();
  const partner = select('', [{ value: '', label: 'Choisir un compte partenaire' }, ...(state.workspace?.team || [])
    .filter(member => String(member.role || '').toUpperCase() === 'PARTNER')
    .map(member => ({ value: member.id, label: member.name || [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email || member.id }))]);
  const action = select('grant', [{ value: 'grant', label: 'Accorder un accès' }, { value: 'revoke', label: 'Retirer cet accès' }]);
  const note = textarea('', { rows: 2, minLength: 5, maxLength: 2000, required: true });
  const confirmed = h('input', { type: 'checkbox' });
  let item, entries = [], cursor = '', busy = false, accessCommand;
  let replyCommand = retained?.command, artifact = retained?.artifact, attachedSource = retained?.source;
  const send = button('Enregistrer la réponse', { iconName: 'send', kind: 'primary', onClick: sendReply });
  const save = button('Appliquer cet accès', { iconName: 'key', onClick: saveAccess });
  const replyForm = h('section', { class: 'native-panel stack' }, h('h3', { text: 'Répondre' }),
    field('Message', response), field('Pièce jointe facultative', picker), fileLabel, remove, send);
  const sharing = h('section', { class: 'native-panel stack' }, h('h3', { text: 'Accès au dossier' }),
    h('p', { text: 'Le compte choisi verra le titre, la prestation ou demande, l’échéance et les messages du portail.' }),
    field('Compte partenaire', partner), field('Action', action), field('Motif', note),
    field('Je confirme la modification de cet accès', confirmed), save);
  const canManageAccess = manage && ['OWNER', 'ADMIN'].includes(String(state.user?.role).toUpperCase())
    && ['manageAccess', 'manageSuppliers'].every(permission => state.user?.permissions?.includes(permission));
  replyForm.hidden = true;
  sharing.hidden = !canManageAccess;
  root.append(summary, button('Relire le dossier', { iconName: 'sync', onClick: () => load() }), log, feedback, replyForm, sharing);
  function draw() {
    const closed = ['completed', 'closed', 'cancelled'].includes(item.state);
    summary.replaceChildren(h('strong', { text: item.title }),
      h('p', { text: [item.requestType, states[item.state] || item.state,
        item.dueAt && formatDate(item.dueAt)].filter(Boolean).join(' · ') }), h('p', { text: item.request || '' }));
    replyForm.hidden = closed;
    response.disabled = picker.disabled = remove.disabled = busy;
    send.disabled = busy || closed;
    save.disabled = busy;
    log.replaceChildren(h('h3', { text: 'Échanges' }), ...entries.map(entry =>
      h('article', { class: 'native-panel stack' }, h('time', { dateTime: entry.createdAt, text: formatDate(entry.createdAt) }),
        h('p', { text: entry.body }), entry.fileID && button('Télécharger ' + entry.name, { iconName: 'download', onClick: async () => {
          try { await call('/v1/files/' + encodeURIComponent(entry.fileID) + '/content', { download: true }); }
          catch (error) {
            if (scope() !== owner) return;
            if ([401, 403, 404].includes(error.status)) await load();
            feedback.replaceChildren(failure(error));
          }
        } }))));
    if (!entries.length) log.append(h('p', { text: 'Aucun échange enregistré dans ce dossier.' }));
    if (cursor) log.append(button('Charger la suite', { onClick: () => load(true) }));
  }
  async function read(more = false) {
    const data = await call(path + '/entries' + (more && cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
    if (scope() !== owner || !root.isConnected) return;
    item = data.item;
    entries = [...new Map([...(more ? entries : []), ...(data.items || [])].map(entry => [entry.id, entry])).values()];
    cursor = data.nextCursor || '';
    draw();
  }
  function clearUnavailable(error) {
    item = null;
    entries = [];
    cursor = '';
    summary.replaceChildren(emptyState('Dossier indisponible', 'Vérifiez que le droit d’accès est toujours accordé.'));
    log.replaceChildren();
    replyForm.hidden = true;
    if ([401, 403, 404].includes(error.status)) {
      drafts?.delete(record.id);
      response.value = picker.value = '';
      replyCommand = draftFile = artifact = attachedSource = null;
      showFile();
    }
  }
  async function load(more = false) {
    if (busy) return;
    busy = true;
    send.disabled = save.disabled = true;
    feedback.textContent = 'Lecture des échanges…';
    try { await read(more); feedback.textContent = ''; }
    catch (error) {
      clearUnavailable(error);
      feedback.replaceChildren(failure(error));
    } finally { busy = false; if (item) draw(); }
  }
  async function submit(actionPath, payload) {
    busy = true;
    if (item) draw();
    let data;
    try {
      data = await call(actionPath, { method: 'POST', body: payload.body, operationID: payload.body.id });
    } catch (error) {
      if ([401, 403, 404].includes(error.status)) clearUnavailable(error);
      if (error.status === 409 && actionPath.endsWith('/entries')) replyCommand = null;
      feedback.replaceChildren(failure(error));
      return false;
    } finally { busy = false; if (item) draw(); }
    if (scope() !== owner) return false;
    feedback.textContent = data.message || 'Action enregistrée.';
    return true;
  }
  async function refreshAfterWrite() {
    await load();
    if (scope() === owner) await onChanged();
  }
  async function sendReply() {
    if (!item || busy || !response.reportValidity()) return;
    const text = response.value.trim(), file = draftFile;
    if (text.length < 5) { feedback.textContent = 'Indiquez au moins cinq caractères.'; return; }
    if (file && attachedSource !== file) {
      busy = true;
      draw();
      try {
        artifact = (await uploadFile(file, 'workflowAttachment', state.user.id)).id;
        if (scope() !== owner) return;
        attachedSource = file;
      } catch (error) { feedback.replaceChildren(failure(error)); return; }
      finally { busy = false; if (item) draw(); }
    }
    const fileID = file ? artifact : null;
    if (replyCommand?.body.body !== text || replyCommand.body.fileID !== fileID)
      replyCommand = command(null, { version: item.version, body: text, fileID });
    if (await submit(path + '/entries', replyCommand)) {
      response.value = picker.value = '';
      replyCommand = draftFile = artifact = attachedSource = null;
      drafts?.delete(record.id);
      showFile();
      await refreshAfterWrite();
    }
  }
  async function saveAccess() {
    if (!item || busy || !canManageAccess || !partner.value || !note.reportValidity() || !confirmed.checked) {
      feedback.textContent = 'Choisissez le partenaire, indiquez le motif et confirmez la modification.';
      return;
    }
    accessCommand = command(accessCommand, { version: item.version, userID: partner.value,
      revoke: action.value === 'revoke', note: note.value.trim() });
    if (await submit(path + '/access', accessCommand)) {
      accessCommand = null;
      note.value = ''; confirmed.checked = false;
      toast('Accès au dossier mis à jour.');
      await refreshAfterWrite();
    }
  }
  const dialog = modal({ title: record.title, content: root, wide: true, beforeClose: () => !busy,
    onClose: () => {
      if (scope() !== owner || !drafts) return;
      if (response.value.trim() || draftFile) drafts.set(record.id, {
        text: response.value, file: draftFile, artifact, source: attachedSource, command: replyCommand
      });
      else drafts.delete(record.id);
    } });
  void load();
  return dialog;
}
