import { collaborationPreparation, previewCollaboration } from '../native/collaboration-dossier.js';
import { openRecord } from '../focus-records.js';
import { pageHeader, icon, searchField } from '../ui.js';
import { statusDot } from '../native/components.js';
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
  mission: 'Envisager une mission', state: 'Changer l’état', appointment: 'Rendez-vous', interviewNote: 'Note d’entretien',
  correctAnswers: 'Correction interne'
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
  return h('details', {class:'sq-collaboration-disclosure'}, h('summary', {}, h('strong',{text:label}),icon('ChevronDown',14)), stack(...children));
}
const stateBadge = (value) => statusDot(value, states[value], ['new','reviewing'].includes(value) ? 'blue' : 'gray');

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
  const information = h('div',{class:'sq-collaboration-details'});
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

export async function openCase(summary, changed = () => {}, openPerson = id => setRoute('people','personnes',id)) {
  const read = () => call(rootPath + '/' + summary.id);
  let detail = await read();
  const information = stack();
  const history = stack();
  const responses = stack();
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
      h('div',{class:'sq-collaboration-identity'},h('span',{class:'sq-tool-symbol'},icon('user',19)),
        h('div',{},h('strong',{text:current.email}),h('small',{text:'Adresse e-mail déclarée'})),stateBadge(current.state)),
      h('dl',{class:'sq-collaboration-facts'},...[['Référence',current.reference],['Reçu le',shortDate(current.receivedAt)],
        ['Conservation jusqu’au',shortDate(current.expiresAt)]].map(([label,value])=>
        h('div',{},h('dt',{text:label}),h('dd',{text:value}))))
    );
    history.replaceChildren(...(current.entries.length ? current.entries.map(entry => stack(
      h('strong', { text: (operations[entry.kind] || 'Suivi') + ' · ' + shortDate(entry.createdAt) }),
      h('p', { text: entry.kind === 'state' ? states[entry.body] : entry.body }),
      entry.eventId ? button('Ouvrir le rendez-vous', { iconName:'calendar', onClick:()=>{ dialog.close(); openRecord('events',entry.eventId); } }) : null
    )) : [h('p', { text: 'Aucune action enregistrée.' })]));
    responses.replaceChildren(...answersAsDisplayed(current).map(item => stack(
      h('small', { text: item.section }), h('strong', { text: item.question }), h('p', { text: item.answer })
    )));
    changed(current);
  }
  function answersAsDisplayed(row) {
    const corrections = new Map((row.answerCorrections || []).map(item => [item.index, item.answer]));
    return row.answers.map((item, index) => ({...item, answer: corrections.get(index) ?? item.answer}));
  }
  function correct() {
    const revision = detail.revision;
    const displayed = answersAsDisplayed(detail);
    const fields = displayed.map(item => textarea(item.answer, { rows: 2, maxLength: 3000 }));
    let busy = false;
    const feedback = h('div', { role: 'status' });
    modal({ title: 'Corriger les réponses internes', wide: true, beforeClose: () => !busy,
      content: stack(h('p', { text: 'Le questionnaire transmis d’origine reste disponible pour le suivi du candidat.' }),
        ...fields.map((control, index) => field(displayed[index].question, control)), feedback),
      actions: [{ label: 'Enregistrer les corrections', kind: 'primary', icon: 'check', onClick: async close => {
        if (busy) return;
        const corrections = fields.flatMap((control,index) => control.value === displayed[index].answer ? [] : [{index,answer:control.value}]);
        if (!corrections.length) return close();
        if (corrections.length > 128) { feedback.textContent = 'Enregistrez au maximum 128 corrections à la fois.'; return; }
        busy = true;
        try { update(await call(rootPath + '/' + detail.id, { method: 'POST', body: { action:'correctAnswers', revision, corrections } })); busy=false; close(); }
        catch (error) { feedback.textContent = errorMessage(error); }
        finally { busy = false; }
      } }] });
  }
  function interview() {
    const note = textarea('', { rows: 4, maxLength: 3000, required: true });
    const issue = h('p', { role: 'status' }), operationId = crypto.randomUUID(), revision = detail.revision;
    let busy = false;
    modal({ title: 'Note d’entretien', content: stack(field('Note interne', note), issue), beforeClose: () => !busy,
      actions: [{ label:'Enregistrer la note', kind:'primary', icon:'check', onClick:async close=>{
        if (busy || !note.value.trim()) return;
        busy = true;
        try { update(await call(rootPath + '/' + detail.id,{method:'POST',body:{ action:'interviewNote',operationId,revision,text:note.value.trim() }}));busy=false;close(); }
        catch(error){ issue.textContent=errorMessage(error); }
        finally{ busy=false; }
      } }] });
  }
  function schedule() {
    const start = input('', { type:'datetime-local', required:true });
    const duration = input('30', { type:'number', min:15, max:120, step:1, required:true });
    const feedback = h('p', { role:'status' });
    const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    let eventId = crypto.randomUUID();
    let busy = false;
    for (const control of [start,duration]) control.addEventListener('change',()=> { eventId = crypto.randomUUID(); });
    modal({ title:'Planifier l’entretien', beforeClose:()=>!busy,
      content:stack(field('Date et heure · ' + timeZone,start),field('Durée en minutes',duration),
        h('p',{text:'Un créneau « Entretien de collaboration » est ajouté au calendrier. Le lien avec le candidat est visible dans son dossier.'}),feedback),
      actions:[{ label:'Ajouter au calendrier', kind:'primary', icon:'calendar', onClick:async close=>{
        if(busy||!start.reportValidity()||!duration.reportValidity()) return;
        const startsAt=new Date(start.value);
        if(!Number.isFinite(startsAt.valueOf())||startsAt.valueOf()<=Date.now()){
          feedback.textContent='Choisissez une date et une heure à venir.';
          return;
        }
        busy=true;
        start.disabled=true;
        duration.disabled=true;
        try {
          update(await call(rootPath+'/'+detail.id,{method:'POST',body:{action:'scheduleAppointment',
            revision:detail.revision,eventId,startsAt:startsAt.toISOString(),durationMinutes:duration.valueAsNumber,timeZone}}));
          busy=false;
          close();
        } catch(error) {
          feedback.textContent=errorMessage(error);
        } finally {
          busy=false;
          start.disabled=false;
          duration.disabled=false;
        }
      }}] });
  }
  const ideas = detail.ideas.map(idea => card(idea.area, pace[idea.timing], stack(
    h('strong', { text: idea.idea }),
    h('p', { text: 'Réponses à l’origine de la piste · ' + idea.evidence.join(' · ') }),
    h('p', { text: 'Appui indiqué · ' + idea.support }),
    h('p', { text: idea.prompt })
  )));
  const dialog = modal({
    title: detail.name, subtitle:'Dossier de collaboration', wide: true, className:'sq-collaboration-sheet',
    content: stack(information,
      button('Ouvrir la fiche People', { onClick: () => { dialog.close(); void openPerson(detail.personId); } }),
      actions(button('Aperçu A4', { iconName:'document', onClick:()=>previewCollaboration(detail, answersAsDisplayed(detail)) }),
        button('Corriger les réponses', { iconName:'edit', onClick:correct }),
        button('Note d’entretien', { iconName:'document', onClick:interview }),
        hasAny('manageTasks') ? button('Planifier l’entretien', { iconName:'calendar', onClick:schedule }) : null),
      publicFollowup.pane, followup.form,
      hasAny('manageSuppliers') ? collaborationPreparation(detail) : null,
      disclosure('Pistes pour l’échange', ...ideas), disclosure('Réponses transmises', responses), disclosure('Suivi interne', history))
  });
  update(detail);
}

export async function renderCollaboration({ personId, openPerson } = {}) {
  const root = h('div',{class:'sq-pane sq-collaboration-page'});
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
  const results = h('div',{class:'sq-collaboration-results'});
  const feedback = h('div');
  const search = input('', { type: 'search', maxLength: 150, placeholder:'Nom, e-mail ou référence' });
  const filter = select('', [{ value: '', label: 'Tous les états' }, ...options]);
  const filterButton = button('Rechercher', { type:'submit',kind:'primary',iconName:'search' });
  const controls = h('form', { class:'sq-collaboration-filter' },searchField(search,'Nom, adresse e-mail ou référence'),
    field('État du dossier', filter),filterButton);
  let applied = new URLSearchParams();
  let next = null;
  let records = [];
  let loading = false;
  let stopped = false;
  let open = false;
  lifecycle(root, () => { stopped = true; });

  function draw() {
    const rows = records.map(item => h('button',{class:'sq-collaboration-row',type:'button',onClick:async () => {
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
      }},h('span',{class:'sq-tool-symbol'},icon('document',18)),
      h('span',{class:'sq-collaboration-row-meta'},h('strong',{text:item.name}),
        h('small',{text:item.reference+' · '+shortDate(item.receivedAt)})),
      stateBadge(item.state),icon('ArrowRight',12)));
    results.replaceChildren(rows.length?h('section',{class:'sq-collaboration-directory'},
      h('header',{},h('h2',{text:'Demandes reçues'}),h('span',{text:String(rows.length),'aria-label':rows.length+' dossiers affichés'})),
      ...rows):emptyState('Aucun dossier','Aucune demande ne correspond à cette recherche.'));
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
