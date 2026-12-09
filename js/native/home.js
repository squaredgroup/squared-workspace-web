import { h, icon, button, field, input, textarea, modal, toast, errorMessage } from '../ui.js';
import { state, setRoute, subscribe } from '../store.js';
import { getDraft, saveDraft, scopeKey } from '../focus-state.js';
import { isMine, isFinished, dueOf, titleOf, valueOf, dayKey, dateLabel, normalize } from '../focus-model.js';
import { editRecord, canEditRecord, openRecord } from '../focus-records.js';
import { loadWorkspace } from '../api.js';
import { call } from './api.js';
import { galet, followPointer } from './galet.js';

const key = 'squad-home-composer';
const unaccented = value => String(value).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const zone = () => state.settings?.timezone || 'Europe/Paris';
const rows = name => Array.isArray(state.workspace?.[name]) ? state.workspace[name] : [];
const archived = id => (state.workspace?.intelligence?.archivedEntityIDs || []).includes(id);
const identity = () => scopeKey() + ':' + (state.sessionId || '');
let conversation = { account: '', turns: [], pending: null };
subscribe(() => {
  const account = identity();
  if (account !== conversation.account) {
    clearTimeout(conversation.pending?.timer);
    conversation = { account, turns: [], pending: null };
  }
});

function targets() {
  const now = new Date();
  const open = rows('tasks').filter(row => row.id && isMine(row, state.user.id) && !isFinished(row) && !archived(row.id))
    .sort((a, b) => (dayKey(dueOf(a), zone()) || '9999').localeCompare(dayKey(dueOf(b), zone()) || '9999'));
  const eventDetails = new Map((state.workspace?.enterprise?.eventDetails || []).map(row => [row.eventID,row]));
  const scheduled = rows('events').map(row => ({ row, date: new Date(valueOf(eventDetails.get(row.id), 'startsAt') || valueOf(row, 'startsAt', 'startAt', 'start_at')) }))
    .filter(({ row, date }) => row.id && !isFinished(row) && !archived(row.id) && date >= now)
    .sort((a, b) => a.date - b.date);
  const unread = rows('conversations').filter(row => row.id && Number(valueOf(row, 'unread', 'unreadCount')) > 0);
  return { open, scheduled, unread };
}

function resolve(message, previous) {
  const command = unaccented(message);
  const match = command.match(/^(?:peux-tu |je veux )?(?:cree(?:r)?|prepare(?:r)?|ajoute(?:r)?|note(?:r)?)\s+(?:(?:une?|l[’'])\s*)?(tache|projet|evenement|rendez-vous|note|idee)\b\s*(?::|pour\b|intitulee?\b)?\s*/);
  if (!match && /^(?:finalement\s+|plutot\s+)?(?:demain|aujourd'hui|apres-demain|\d{4}-\d{2}-\d{2})$/i.test(command)
      && previous && /\b(tache|projet|evenement|rendez-vous)\b/.test(unaccented(previous))) {
    return resolve(previous.replace(/\s+(?:après-demain|demain|aujourd[’']hui|\d{4}-\d{2}-\d{2})[.!]?$/i, '') + ' ' + message.replace(/^(?:finalement|plutôt)\s+/i, ''), '');
  }
  if (match) {
    const source = message.slice(match[0].length).trim();
    const [line = '', ...description] = source.split(/\r?\n/);
    const kind = { tache: 'tasks', projet: 'projects', evenement: 'events', 'rendez-vous': 'events', note: 'note', idee: 'note' }[match[1]];
    let title = line, date = '', clock = '';
    if (kind !== 'note') {
      const ending = title.match(/\s+(après-demain|demain|aujourd[’']hui|\d{4}-\d{2}-\d{2})(?:\s+à\s+(\d{1,2})(?:[:h](\d{2}))?)?[.!]?$/i);
      if (ending) {
        const word = unaccented(ending[1]);
        if (/^\d/.test(word)) date = dayKey(word);
        else {
          const start = new Date(dayKey(new Date(), zone()) + 'T12:00:00Z');
          start.setUTCDate(start.getUTCDate() + (word === 'demain' ? 1 : word === 'apres-demain' ? 2 : 0));
          date = start.toISOString().slice(0, 10);
        }
        if (ending[2] && Number(ending[2]) < 24 && Number(ending[3] || 0) < 60) clock = ending[2].padStart(2, '0') + ':' + (ending[3] || '00');
        title = title.slice(0, ending.index).trim();
      }
    }
    return { kind, title, detail: description.join('\n'), date, clock };
  }
  if (/priorites|a faire|retard/.test(command)) return { kind: 'priorities' };
  if (/agenda|calendrier|rendez-vous/.test(command)) return { kind: 'agenda' };
  if (/message|non lus/.test(command)) return { kind: 'messages' };
  if (/tableau de bord/.test(command)) return { kind: 'dashboard' };
  if (/ressources humaines|\brh\b|embauche|prestataire|paie|salarie/.test(command)) return { kind: 'hr' };
  return { kind: 'help' };
}

function noteEditor(turn) {
  const title = input(turn.reply.title, { required: true, minLength: 2, maxLength: 240 });
  const detail = textarea(turn.reply.detail, { rows: 4, maxLength: 18000 });
  const account = identity();
  const report = h('p', { class: 'muted', role: 'status' });
  let close, receipt;
  const save = async () => {
    if (!title.value.trim() || title.value.trim().length < 2) { title.reportValidity(); return; }
    if (account !== identity()) return;
    const control = dialog.panel.querySelector('.modal-actions button');
    control.disabled = true;
    try {
      const user = state.user;
      const now = new Date().toISOString();
      const id = turn.noteID ||= crypto.randomUUID();
      const row = { id, entityKind: 'member', entityID: user.id, kind: 'note', title: title.value.trim(),
        detail: detail.value.trim(), owner: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email,
        status: 'planned', tags: [], isCompleted: false, createdAt: now, updatedAt: now, ownerID: user.id };
      const path = [{ key: 'enterprise' }, { key: 'operationalRecords' }, { identityKey: 'id', identityValue: id }];
      // Keep the command stable if delivery is interrupted and the member retries.
      receipt ||= { operations: [{ path, beforeExists: false, afterExists: true, after: row }] };
      await call('/v1/workspace/mutations', { method: 'POST', body: receipt, operationID: id });
      turn.saved = true;
      await loadWorkspace().catch(() => null);
      conversation.redraw?.();
      if (state.route.section === 'today') window.dispatchEvent(new Event('sq:view-refresh'));
      close();
      toast('Note enregistrée');
    } catch (error) {
      report.textContent = errorMessage(error);
      if (error.status && error.status < 500 && error.status !== 408) { receipt = null; turn.noteID = null; }
    } finally { control.disabled = false; }
  };
  const dialog = modal({ title: 'Préparer une note personnelle',
    content: h('div', { class: 'stack' }, field('Titre', title), field('Note', detail), report),
    actions: [{ label: 'Enregistrer la note', kind: 'primary', icon: 'check', onClick: save }] });
  ({ close } = dialog);
}

function recordButton(domain, row, detail = '') {
  return button(titleOf(row) + (detail ? ' · ' + detail : ''), {
    iconName: domain === 'events' ? 'calendar' : domain === 'conversations' ? 'messages' : 'check',
    onClick: () => openRecord(domain, row.id)
  });
}

function replyCard(turn) {
  const { kind, title, detail, date, clock } = turn.reply;
  const result = h('div', { class: 'squad-home-reply' });
  const heading = label => result.append(h('h2', { text: label }));
  const description = text => result.append(h('p', { text }));
  const target = targets();
  if (['tasks', 'projects', 'events', 'note'].includes(kind)) {
    if (kind !== 'note' && !canEditRecord(kind)) {
      heading('Action indisponible'); description('Vos accès actuels ne permettent pas cette action.'); return result;
    }
    const label = { tasks: 'une tâche', projects: 'un projet', events: 'un événement', note: 'une note personnelle' }[kind];
    heading('Préparer ' + label);
    if (title) description(title + (date ? ' · ' + dateLabel(date, zone()) : '') + (clock ? ' à ' + clock : ''));
    if (turn.saved) {
      description('Fiche enregistrée.');
      if (turn.recordID) result.append(button('Ouvrir la fiche', { iconName: 'document', onClick: () => openRecord(kind, turn.recordID) }));
      else result.append(button('Retrouver la note', { iconName: 'document', onClick: () => setRoute('today', 'personal-notes') }));
    } else result.append(button('Ouvrir le brouillon', { iconName: 'edit', kind: 'primary', onClick: () => {
      if (kind === 'note') return noteEditor(turn);
      const eventDate = kind === 'events' && date && clock ? new Date(date + 'T' + clock + ':00') : null;
      const defaults = { title, description: detail, assigneeID: state.user.id,
        ...(date ? { dueAt: date } : {}), ...(eventDate ? { startsAt: eventDate.toISOString(), endsAt: new Date(+eventDate + 3600000).toISOString() } : {}) };
      editRecord(kind, null, async row => {
        if (row?.id) { turn.recordID = row.id; turn.saved = true; }
        conversation.redraw?.();
      }, defaults);
    } }));
    return result;
  }

  if (kind === 'priorities') {
    heading('Vos priorités');
    const overdue = target.open.filter(row => dayKey(dueOf(row), zone()) && dayKey(dueOf(row), zone()) < dayKey(new Date(), zone())).length;
    description(target.open.length ? target.open.length + ' tâche(s) ouverte(s)' + (overdue ? ', dont ' + overdue + ' en retard.' : '.') : 'Aucune tâche ouverte ne vous est attribuée.');
    result.append(...target.open.slice(0, 3).map(row => recordButton('tasks', row, dateLabel(dueOf(row), zone()))));
  } else if (kind === 'agenda') {
    heading('Prochains rendez-vous');
    if (!target.scheduled.length) description('Aucun événement à venir dans le calendrier Workspace.');
    result.append(...target.scheduled.slice(0, 3).map(({ row, date }) => recordButton('events', row, dateLabel(date, zone()))));
    result.append(button('Ouvrir le calendrier', { iconName: 'calendar', onClick: () => setRoute('planning') }));
  } else if (kind === 'messages') {
    heading('Messages non lus');
    if (!target.unread.length) description('Aucun message non lu dans Workspace.');
    result.append(...target.unread.slice(0, 3).map(row => recordButton('conversations', row)));
    result.append(button('Ouvrir les conversations', { iconName: 'messages', onClick: () => setRoute('messages') }));
  } else if (kind === 'dashboard' || kind === 'hr') {
    const allowed = kind !== 'hr' || canReadHR();
    heading(allowed ? (kind === 'hr' ? 'Ressources humaines' : 'Tableau de bord') : 'Action indisponible');
    if (allowed) result.append(button('Ouvrir la page', { iconName: kind === 'hr' ? 'users' : 'grid',
      onClick: () => kind === 'hr' ? setRoute('team', 'human-resources') : setRoute('dashboard') }));
  } else {
    heading('Que souhaitez-vous faire ?');
    description('Je peux préparer une tâche, un projet, un événement ou une note. Demandez aussi vos priorités, votre agenda ou vos messages non lus.');
  }
  return result;
}

const canReadHR = () => (state.user?.permissions || []).some(p => ['viewHR', 'manageHR', 'manageSuppliers'].includes(p));

export function renderHome() {
  const current = conversation;
  const root = h('section', { class: 'squad-home', 'aria-label': 'Accueil' });
  const flow = h('div', { class: 'squad-home-flow' });
  const history = h('div', { class: 'squad-home-history', 'aria-live': 'polite' });
  const greeting = h('div', { class: 'squad-home-greeting' });
  const priorityCards = h('div', { class: 'squad-home-priorities' });
  const shelf = h('section', { class: 'squad-home-priority-area' },
    h('h2', { class: 'squad-home-priority-label', text: 'À votre attention' }),priorityCards);
  const area = textarea(current.pending ? '' : getDraft(key), { rows: 2, maxLength: 3000 });
  area.setAttribute('aria-label', 'Votre message à l’assistant');
  const shortcuts = h('div', { class: 'squad-home-shortcuts' });
  const submit = h('button', { type: 'submit', class: 'squad-home-send', 'aria-label': 'Envoyer la demande' }, icon('ArrowUpRightSmall', 18));
  const form = h('form', { class: 'squad-home-form' }, h('div', { class: 'squad-home-input' }, area, submit), shortcuts);
  const member = state.user;
  const full = [member.firstName, member.lastName].filter(Boolean).join(' ');
  const name = member.company && normalize(full) === normalize(member.company) ? full : member.firstName || member.first_name;
  const badge = name ? followPointer(h('span', { class: 'squad-greeting-badge', text: name }), 10) : null;
  greeting.append(galet(), h('h1', {}, h('span', { text: 'Bonjour 👋' }), badge),
    h('p', { text: 'Que souhaitez-vous faire aujourd’hui ?' }));
  const prefill = text => { area.value = text; saveDraft(key, text); refreshInput(); area.focus(); };
  const prompts = [
    ...(canEditRecord('tasks') ? [['Créer une tâche', 'check', 'Crée une tâche : ']] : []),
    ['Noter une idée', 'edit', 'Crée une note : '],
    ['Mon agenda', 'calendar', 'Que prévoit mon agenda ?']
  ];
  shortcuts.append(...prompts.map(([title, image, message]) => button(title, { iconName: image, onClick: () => prefill(message) })),
    button('Boîte métier', { iconName: 'notification', onClick: () => setRoute('activity', 'op-inbox') }));

  const { open, scheduled, unread } = targets();
  const choices = [
    open[0] && ['Tâche à suivre', titleOf(open[0]), 'check', () => openRecord('tasks', open[0].id)],
    scheduled[0] && ['Prochain rendez-vous', titleOf(scheduled[0].row), 'calendar', () => openRecord('events', scheduled[0].row.id)],
    unread[0] && ['Message à lire', titleOf(unread[0]), 'messages', () => openRecord('conversations', unread[0].id)]
  ].filter(Boolean);
  for (const [title, detail, image, openItem] of choices) priorityCards.append(h('button', {
    class: 'squad-priority', type: 'button', onClick: openItem
  }, h('span', { class: 'squad-priority-icon' }, icon(image, 16)), h('span', {}, h('strong', { text: title }), h('small', { text: detail })), icon('ArrowRight', 13)));

  const refreshInput = () => {
    area.placeholder = current.turns.length ? 'Écrivez votre prochain message…' : 'Demandez à Workspace…';
    area.disabled = Boolean(current.pending);
    submit.disabled = Boolean(current.pending) || !area.value.trim();
  };
  const draw = () => {
    if (conversation !== current) return;
    const welcome = !current.turns.length && !current.pending;
    root.classList.toggle('is-welcome', welcome);
    greeting.hidden = shortcuts.hidden = !welcome;
    shelf.hidden = !welcome || !choices.length;
    history.hidden = welcome;
    const messages = current.turns.map((turn, index) => h('article', { class: 'squad-home-turn' },
      h('p', { class: 'squad-home-message', text: turn.text }),
      button('Reprendre ce message', { className: 'squad-home-rewind', iconName: 'UpdateRight', disabled: !!current.pending, onClick: () => {
        let close;
        ({ close } = modal({ title: 'Revenir à ce message ?', content: h('p', { text: 'Le message revient dans la saisie et les réponses suivantes sont retirées. Les fiches enregistrées sont conservées.' }),
          actions: [{ label: 'Reprendre le message', kind: 'primary', onClick: () => {
            current.turns.splice(index); close(); prefill(turn.text); draw();
          } }] }));
      } }), replyCard(turn)));
    if (current.pending) messages.push(h('article', { class: 'squad-home-turn' },
      h('p', { class: 'squad-home-message', text: current.pending.text }),
      h('div', { class: 'squad-home-reply' }, h('p', { text: 'Je prépare votre réponse…' }),
        button('Annuler l’envoi', { onClick: () => {
          const pending = current.pending;
          clearTimeout(pending.timer); current.pending = null; draw(); prefill(pending.text);
        } }))));
    history.replaceChildren(...messages);
    refreshInput();
  };
  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = area.value.trim();
    if (!text || text.length > 3000 || current.pending) return;
    const pending = { text };
    area.value = '';
    current.pending = pending;
    saveDraft(key, text);
    draw();
    pending.timer = setTimeout(() => {
      if (conversation !== current || current.pending !== pending) return;
      const previous = current.turns.at(-1)?.text;
      current.turns.push({ text, reply: resolve(text, previous) });
      current.pending = null;
      saveDraft(key, '');
      current.redraw?.();
    }, 420);
  });
  area.addEventListener('input', () => { saveDraft(key, area.value); refreshInput(); });
  area.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) { event.preventDefault(); form.requestSubmit(); }
  });
  root.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return;
    const rect = root.getBoundingClientRect();
    root.style.setProperty('--mesh-x', event.clientX - rect.left + 'px');
    root.style.setProperty('--mesh-y', event.clientY - rect.top + 'px');
  }, { passive: true });
  root.addEventListener('pointerleave', () => { root.style.removeProperty('--mesh-x'); root.style.removeProperty('--mesh-y'); });
  flow.append(greeting, history, form, shelf);
  root.append(flow);
  current.redraw = draw;
  draw();
  return root;
}

export function renderPersonalNotes() {
  const confirmed = (state.workspace?.enterprise?.operationalRecords || []).filter(row =>
    row.kind === 'note' && row.entityKind === 'member' && row.entityID === state.user.id && row.ownerID === state.user.id);
  return h('section', { class: 'sq-pane stack' }, h('h1', { text: 'Notes personnelles' }),
    button('Noter une idée', { iconName: 'edit', onClick: () => noteEditor({ reply: { title: '', detail: '' } }) }),
    ...confirmed.map(row => h('article', { class: 'native-panel' }, h('h2', { text: row.title }), h('p', { text: row.detail }))),
    confirmed.length ? null : h('p', { class: 'muted', text: 'Aucune note personnelle enregistrée.' }));
}
