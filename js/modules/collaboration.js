import { pageHeader, row } from '../ui.js';
import {
  actions, button, call, card, emptyState, errorMessage, field, h, hasAny, input, lifecycle,
  modal, notice, select, setRoute, stack, textarea
} from '../native/operation-kit.js';

const rootPath = '/v1/people/collaboration-cases';
const states = {
  new: 'Nouveau', reviewing: 'À l’étude', exchange: 'Échange à préparer',
  mission: 'Mission envisagée', closed: 'Clôturé', archived: 'Archivé'
};
const operations = {
  note: 'Ajouter une note', exchange: 'Préparer un échange',
  mission: 'Envisager une mission', state: 'Changer l’état'
};
const publicLabels = {
  received: 'Demande reçue', reviewing: 'En cours d’étude',
  preparing: 'Suite en préparation', completed: 'Traitement terminé'
};
const pace = {
  now: 'Dès maintenant, selon la personne', supported: 'Avec accompagnement',
  learn: 'À apprendre progressivement', unsure: 'À clarifier ensemble'
};
const options = Object.entries(states).map(([value, label]) => ({ value, label }));
const calendar = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' });
const publicationDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const shortDate = value => calendar.format(new Date(value));

function disclosure(label, ...children) {
  return h('details', {}, h('summary', { text: label }), stack(...children));
}

function actionsPane(detail, read, updated) {
  const operation = select('note', Object.entries(operations).map(([value, label]) => ({ value, label })));
  const stateField = select(detail.state, options);
  const draft = textarea('', { rows: 4, maxLength: 3000, required: true });
  const stateRow = field('Nouvel état', stateField);
  const draftRow = field('Texte du suivi interne', draft);
  const feedback = h('div');
  let busy = false;

  function adjust() {
    stateRow.hidden = operation.value !== 'state';
    draftRow.hidden = operation.value === 'state';
    draft.required = operation.value !== 'state';
  }
  operation.addEventListener('change', adjust);
  adjust();

  const save = button('Enregistrer', { kind: 'primary', type: 'submit' });
  const refresh = button('Actualiser', { onClick: async () => {
    if (busy) return;
    busy = true;
    try {
      const current = await read();
      if (current.revision !== detail.revision) {
        detail = current;
        stateField.value = current.state;
        feedback.replaceChildren(notice('Dossier actualisé. Votre saisie est conservée.'));
        updated(current);
      } else {
        feedback.replaceChildren(notice('Dossier à jour.'));
      }
    } catch (error) {
      feedback.replaceChildren(notice(errorMessage(error), 'error'));
    } finally { busy = false; }
  } });
  const form = h('form', { class: 'sq-pane' }, field('Suivre le dossier', operation),
    stateRow, draftRow, actions(refresh, save), feedback);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const action = operation.value;
    const text = draft.value.trim();
    if (action !== 'state' && !text) {
      feedback.replaceChildren(notice('Renseignez le suivi interne.', 'error'));
      draft.focus();
      return;
    }
    const change = action === 'state' ? { state: stateField.value } : { text };
    busy = true;
    save.disabled = true;
    refresh.disabled = true;
    try {
      detail = await call(rootPath + '/' + detail.id, {
        method: 'POST', body: { action, revision: detail.revision, ...change }
      });
      stateField.value = detail.state;
      draft.value = '';
      updated(detail);
      feedback.replaceChildren(notice('Suivi enregistré.'));
    } catch (error) {
      feedback.replaceChildren(notice(errorMessage(error), 'error'));
    } finally {
      busy = false;
      save.disabled = false;
      refresh.disabled = false;
    }
  });
  return {
    form,
    sync(current) {
      if (current.revision <= detail.revision) return;
      if (current.state !== detail.state) stateField.value = current.state;
      detail = current;
    }
  };
}

function publicFollowupPane(publish) {
  const heading = h('h3', { text: 'Suivi visible par la personne', tabIndex: -1 });
  const information = stack();
  const feedback = h('div', { role: 'status' });
  const pane = h('section', { class: 'sq-pane' }, heading, information, feedback);

  function sync(detail) {
    const followup = detail.publicFollowup;
    if (!followup) {
      information.replaceChildren(h('p', { text: 'Ce dossier a été reçu sans lien de suivi candidat.' }));
      return;
    }
    const steps = h('ol', {}, ...followup.steps.map(({ step, publishedAt }) =>
      h('li', { text: `${publicLabels[step]} · ${publicationDate.format(new Date(publishedAt))}` })));
    information.replaceChildren(h('p', { text: 'La personne voit les étapes et leur date de validation. Les notes et actions internes sont privées.' }), steps);
    if (!followup.available.length) return;

    const step = select('', [
      { value: '', label: 'Choisir une étape' },
      ...followup.available.map(value => ({ value, label: publicLabels[value] }))
    ]);
    const confirm = button('Valider et publier l’étape', { kind: 'primary', type: 'submit' });
    confirm.disabled = true;
    step.addEventListener('change', () => { confirm.disabled = !step.value; });
    const form = h('form', {}, field('Étape à publier', step), actions(confirm));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const selectedStep = step.value;
      if (!selectedStep || confirm.disabled) return;
      step.disabled = confirm.disabled = true;
      feedback.replaceChildren();
      try {
        await publish(selectedStep);
        feedback.replaceChildren(notice(`Étape publiée · ${publicLabels[selectedStep]}`));
        heading.focus();
      } catch (error) {
        feedback.replaceChildren(notice(errorMessage(error), 'error'));
      } finally {
        step.disabled = false;
        confirm.disabled = !step.value;
      }
    });
    information.append(form);
  }

  return { pane, sync };
}

async function openCase(summary, changed, openPerson) {
  const read = () => call(rootPath + '/' + summary.id);
  let detail = await read();
  const information = stack();
  const history = stack();
  const followup = actionsPane(detail, read, update);
  const publicFollowup = publicFollowupPane(async step => {
    const updated = await call(rootPath + '/' + detail.id, {
      method: 'POST', body: { action: 'publishStep', revision: detail.revision, step }
    });
    update(updated);
  });
  function update(current) {
    if (current.revision < detail.revision) return;
    detail = current;
    followup.sync(current);
    publicFollowup.sync(current);
    information.replaceChildren(
      h('p', { text: current.reference + ' · ' + states[current.state] }),
      h('p', { text: current.email + ' (adresse déclarée)' }),
      h('p', { text: 'Reçu le ' + shortDate(current.receivedAt) + ' · Conservation jusqu’au ' + shortDate(current.expiresAt) })
    );
    history.replaceChildren(...(current.entries.length ? current.entries.map(entry => stack(
      h('strong', { text: (operations[entry.kind] || 'Suivi') + ' · ' + shortDate(entry.createdAt) }),
      h('p', { text: entry.kind === 'state' ? states[entry.body] : entry.body })
    )) : [h('p', { text: 'Aucune action enregistrée.' })]));
    changed(current);
  }
  const ideas = detail.ideas.map(idea => card(idea.area, pace[idea.timing], stack(
    h('strong', { text: idea.idea }),
    h('p', { text: 'Réponses à l’origine de la piste · ' + idea.evidence.join(' · ') }),
    h('p', { text: 'Appui indiqué · ' + idea.support }),
    h('p', { text: idea.prompt })
  )));
  const answers = detail.answers.map(item => stack(
    h('small', { text: item.section }),
    h('strong', { text: item.question }),
    h('p', { text: item.answer })
  ));
  const dialog = modal({
    title: detail.name, wide: true,
    content: stack(information,
      button('Ouvrir la fiche People', { onClick: () => { dialog.close(); void openPerson(detail.personId); } }),
      publicFollowup.pane, followup.form, disclosure('Pistes pour l’échange', ...ideas),
      disclosure('Réponses transmises', ...answers), disclosure('Suivi interne', history))
  });
  update(detail);
}

export async function renderCollaboration({ personId, openPerson } = {}) {
  const root = stack();
  root.append(pageHeader({
    eyebrow: 'People', title: 'Dossiers de collaboration',
    subtitle: personId ? 'Demandes associées à cette fiche People.' : 'Demandes reçues depuis le questionnaire Squared Group.',
    actions: [button(personId ? 'Tous les dossiers' : 'Retour à People', {
      onClick: () => personId ? setRoute('people', 'collaborations') : setRoute('people')
    })]
  }));
  if (!hasAny('reviewPeople')) {
    root.append(emptyState('Accès réservé', 'Ce suivi est réservé aux personnes habilitées à examiner les dossiers.'));
    return root;
  }
  const results = stack();
  const feedback = h('div');
  const search = input('', { type: 'search', maxLength: 150 });
  const filter = select('', [{ value: '', label: 'Tous les états' }, ...options]);
  const filterButton = button('Rechercher', { type: 'submit', kind: 'primary' });
  const controls = h('form', { class: 'sq-pane' }, field('Nom, adresse e-mail ou référence', search),
    field('État', filter), actions(filterButton));
  let applied = new URLSearchParams();
  let next = null;
  let records = [];
  let loading = false;
  let stopped = false;
  let open = false;
  lifecycle(root, () => { stopped = true; });

  function draw() {
    const rows = records.map(item => row({
      title: item.name, subtitle: item.reference + ' · ' + shortDate(item.receivedAt),
      meta: states[item.state],
      actions: [button('Ouvrir', { onClick: async () => {
        if (open || stopped) return;
        open = true;
        try {
          await openCase(item, current => {
            records = records.map(record => record.id === current.id ? { ...record, state: current.state } : record);
            if (applied.has('state')) records = records.filter(record => record.state === applied.get('state'));
            draw();
          }, openPerson);
        } catch (error) {
          feedback.replaceChildren(notice(errorMessage(error), 'error'));
        } finally { open = false; }
      } })]
    }));
    results.replaceChildren(...(rows.length ? rows : [emptyState('Aucun dossier', 'Aucune demande ne correspond à cette recherche.')]));
    if (next) results.append(button('Charger la suite', { onClick: () => void load(next) }));
  }

  async function load(before) {
    if (loading || stopped) return;
    loading = true;
    try {
      if (!before) {
        applied = new URLSearchParams();
        if (search.value.trim()) applied.set('query', search.value.trim().slice(0, 150));
        if (filter.value) applied.set('state', filter.value);
      }
      const params = new URLSearchParams(applied);
      if (personId) params.set('personId', personId);
      if (before) params.set('before', before);
      const page = await call(rootPath + '?' + params);
      if (stopped) return;
      records = before ? records.concat(page.items) : page.items;
      next = page.next;
      feedback.replaceChildren();
      draw();
    } catch (error) {
      if (!stopped) feedback.replaceChildren(notice(errorMessage(error), 'error'));
    } finally { loading = false; }
  }
  controls.addEventListener('submit', event => { event.preventDefault(); void load(); });
  root.append(controls, feedback, results);
  await load();
  return root;
}
