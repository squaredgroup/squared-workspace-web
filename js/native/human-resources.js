import { hrPages } from './hr-navigation.js';
import { state, setRoute } from '../store.js';
import { uploadFile } from '../api.js';
import { h, icon, input, select, field, button, textarea, pageHeader, emptyState, modal, toast, errorMessage, formatDate, searchField } from '../ui.js';
import { normalize } from '../focus-model.js';
import { call, pages } from './api.js';
import { hasAny, dataTable, confirmDialog, downloadBlob, labelFor, scope } from './components.js';
import { renderDossiers } from './dossiers.js';

const groups = [
  ['Activité et prestataires', ['independent-activity', 'external-contractors']],
  ['Équipe et planning', ['employees', 'staff-planning', 'leave']],
  ['Contrats et suivi du personnel', ['employment-contracts', 'employee-arrival', 'employee-departure', 'hr-documents', 'employer-france']],
  ['Rémunération et paie', ['salaries', 'payroll']]
];


function landing() {
  const root = h('div', { class: 'sq-pane sq-hr-page' }, pageHeader({ eyebrow: 'Organisation', title: 'Ressources humaines',
    subtitle: hrPages[0].summary }));
  const search = input('', { type: 'search', placeholder: 'Rechercher un outil RH' });
  const result = h('div', { class: 'sq-hr-groups' });
  const allowed = hrPages.filter(page => page.id !== 'human-resources' && hasAny(page.permissions));
  const draw = () => {
    const term = normalize(search.value.trim());
    const matches = allowed.filter(page => normalize(page.title + ' ' + page.summary).includes(term));
    result.replaceChildren(...groups.map(([group, ids]) => {
      const tiles = ids.map(id=>matches.find(page=>page.id===id)).filter(Boolean);
      return tiles.length ? h('section', { class: 'sq-hr-group' }, h('h2', { text: group }),
        h('div', { class: 'squad-hr-grid' }, ...tiles.map(page => h('button', { type: 'button', class: 'sq-hr-link',
          onClick: () => setRoute('team', page.id) }, h('span', { class: 'sq-tool-symbol' }, icon(page.icon, 19)),
        h('span', {}, h('strong', { text: page.title }), h('small', { text: page.summary })), icon('ArrowRight', 12))))) : null;
    }).filter(Boolean));
    if (!result.children.length) result.append(allowed.length?emptyState('Aucun outil trouvé', 'Essayez un autre mot-clé.', 'search'):
      emptyState('Outils RH indisponibles','Votre rôle ne donne accès à aucun de ces outils.','shield'));
  };
  search.addEventListener('input', draw);
  if(allowed.length)root.append(searchField(search,'Rechercher un outil RH'));
  root.append(result);
  draw();
  return root;
}

function sourceAction(label, href) {
  return h('a', { href, target: '_blank', rel: 'noopener', text: label });
}
async function employer() {
  const options = [['employer-formality', 'Formalités et registre'], ['occupational-risk', 'Prévention et DUERP'],
    ...(hasAny('manageHR') ? [['payroll-filing', 'Bulletins et déclarations sociales']] : [])];
  const selection = select(options[0][0], options.map(([value, label]) => ({ value, label })));
  const pane = h('div', { class: 'stack' });
  let generation = 0;
  async function draw() {
    const ticket = ++generation;
    try {
      const content = await renderDossiers('hr', { kind: selection.value, fixed: true });
      if (ticket === generation) pane.replaceChildren(content);
    } catch (error) { if (ticket === generation) pane.replaceChildren(emptyState('Dossiers indisponibles', errorMessage(error))); }
  }
  const shortcuts = h('section', { class: 'native-panel stack' }, h('h2', { text: 'Première embauche' }),
    h('div', { class: 'squad-home-shortcuts' }, ...options.slice(0, 2).map(([id, name]) =>
      button(name, { iconName: id === 'occupational-risk' ? 'shield' : 'document', onClick: () => { selection.value = id; void draw(); } })),
      hasAny('manageHR') ? button('Préparer les variables de paie', { iconName: 'wallet', onClick: () => setRoute('team', 'payroll') }) : null));
  selection.addEventListener('change', () => void draw());
  await draw();
  return h('div', { class: 'sq-pane stack' }, pageHeader({ eyebrow: 'Ressources humaines', title: 'Obligations de l’employeur',
    subtitle: 'Conservez les références, échéances et pièces des formalités françaises.' }), shortcuts, field('Dossier à suivre', selection), pane,
    h('section', { class: 'native-panel stack' }, h('h2', { text: 'Formalités en France' }),
      sourceAction('Déclaration préalable à l’embauche', 'https://entreprendre.service-public.gouv.fr/vosdroits/R57098'),
      sourceAction('Registre du personnel et formalités', 'https://entreprendre.service-public.gouv.fr/vosdroits/F23107'),
      sourceAction('Évaluation des risques professionnels', 'https://entreprendre.service-public.gouv.fr/vosdroits/F35360'),
      sourceAction('Déclaration sociale nominative', 'https://entreprendre.service-public.gouv.fr/vosdroits/F34059')));
}

const payrollPath = '/v1/workflows/hr/payroll-';
const transitions = { prepared: ['validated', 'cancelled'], validated: ['sent', 'cancelled'], sent: ['accepted', 'rejected'] };
const payrollStates = { prepared: 'Préparé', validated: 'Validé', sent: 'Transmis · déclaré', accepted: 'Accepté · déclaré', rejected: 'Rejeté · déclaré', cancelled: 'Annulé' };
async function payroll() {
  const owner = scope();
  const mois = new Intl.DateTimeFormat('sv-SE', { timeZone: state.settings?.timezone || 'Europe/Paris', year: 'numeric', month: '2-digit' }).format(new Date());
  const month = input(mois, { type: 'month', required: true });
  const root = h('div', { class: 'sq-pane stack' }, pageHeader({ eyebrow: 'Ressources humaines', title: 'Préparation de la paie',
    subtitle: 'Contrôlez les variables du mois, conservez un lot figé et consignez les retours.' }));
  const pane = h('div', { class: 'stack', 'aria-live': 'polite' });
  const download = (csv, period) => downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'paie-' + period + '.csv');
  const reload = button('Charger le mois', { iconName: 'sync' });
  let generation = 0;
  async function draw() {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month.value)) { month.reportValidity(); return; }
    const token = ++generation;
    const period = month.value;
    pane.setAttribute('aria-busy', 'true');
    try {
      const [preview, batches] = await Promise.all([
        call(payrollPath + 'preparation?' + new URLSearchParams({ month: period })),
        call(payrollPath + 'batches?' + new URLSearchParams({ month: period }))
      ]);
      if (token !== generation || owner !== scope()) return;
      const invalid = preview.quality?.unresolvedMembers || preview.quality?.missingMonthlyAllocations;
      const candidates = (batches.items || []).filter(row => ['rejected', 'cancelled'].includes(row.state));
      const replacement = select('', [{ value: '', label: 'Nouveau lot' }, ...candidates.map(row => ({ value: row.id, label: formatDate(row.createdAt) + ' · ' + payrollStates[row.state] }))]);
      let receipt;
      replacement.addEventListener('change', () => receipt = null);
      const freeze = button('Figer le lot', { kind: 'primary', iconName: 'check', disabled: !!invalid, onClick: async () => {
        if (freeze.disabled || month.value !== period || !await confirmDialog({ title: 'Figer ce lot mensuel ?', message: 'Les variables, leur empreinte et le CSV seront enregistrés.' })) return;
        freeze.disabled = true;
        try {
          receipt ||= { id: crypto.randomUUID(), month: period, expectedSourceHash: preview.sourceHash,
            replacesID: replacement.value || null, confirmed: true };
          await call(payrollPath + 'batches', { method: 'POST', body: receipt, operationID: receipt.id });
          toast('Lot enregistré'); if (month.value === period) await draw();
        } catch (error) { toast(errorMessage(error), 'error'); }
        finally { freeze.disabled = Boolean(invalid); }
      } });
      pane.replaceChildren(h('section', { class: 'native-panel stack' }, h('h2', { text: 'Variables du mois' }),
        h('p', { text: preview.rows + ' ligne(s) · ' + (preview.quality?.unresolvedMembers || 0) + ' collaborateur(s) à rapprocher · ' + (preview.quality?.missingMonthlyAllocations || 0) + ' répartition(s) à renseigner' }),
        button('Télécharger le CSV', { iconName: 'download', onClick: () => download(preview.csv, period) }),
        candidates.length ? field('Lot remplacé', replacement) : null, freeze),
        dataTable({ rows: batches.items || [], name: 'squad-payroll-batches', columns: [
          { id: 'createdAt', label: 'Préparé le', value: r => formatDate(r.createdAt) },
          { id: 'state', label: 'État', value: r => payrollStates[r.state] || r.state }, { id: 'rows', label: 'Lignes' }],
          onOpen: batch => openBatch(batch.id, period) }),
        batches.limited ? h('p', { class: 'muted', text: 'Les 100 derniers lots sont affichés.' }) : null);
    } catch (error) {
      if (token === generation) pane.replaceChildren(emptyState('Préparation indisponible', errorMessage(error), 'wallet'));
    } finally { if (token === generation) pane.removeAttribute('aria-busy'); }
  }

  async function openBatch(id, period) {
    try {
      const data = await call(payrollPath + 'batches/' + encodeURIComponent(id));
      const item = data.item, next = transitions[item.state] || [];
      let busy = false;
      const selector = select(next[0] || '', next.map(value => ({ value, label: payrollStates[value] })));
      const note = textarea('', { rows: 3, minLength: 8, maxLength: 4000, required: true });
      const reference = input('', { maxLength: 300 });
      const proof = h('input', { type: 'file' });
      const issue = h('p', { class: 'inline-error', role: 'status' });
      const details = h('div', { class: 'stack' }, h('p', { text: payrollStates[item.state] + ' · Version ' + item.version }),
        data.sourceChanged ? h('p', { text: 'Les variables du mois ont changé depuis la préparation.' }) : null,
        button('Télécharger le CSV figé', { iconName: 'download', onClick: () => download(data.csv, period) }),
        h('p', { class: 'squad-digest', text: 'SHA-256 ' + item.csvSHA256 }),
        ...data.history.map(event => h('div', { class: 'native-panel stack' }, h('strong', { text: payrollStates[event.state] || event.state }),
          h('p', { text: event.note }), h('p', { text: event.external_reference || '' }))),
        next.length ? h('div', { class: 'stack' }, field('Nouvel état', selector), field('Note de suivi', note),
          field('Référence externe', reference), field('Justificatif', proof)) : null, issue);
      let receipt;
      for (const control of [selector, note, reference, proof]) control.addEventListener('change', () => receipt = null);
      modal({ title: 'Lot de paie · ' + period, content: details, beforeClose: () => !busy,
        actions: next.length ? [{ label: 'Enregistrer la décision', kind: 'primary', icon: 'check', onClick: async close => {
          if (busy || owner !== scope() || !note.reportValidity() || note.value.trim().length < 8) return;
          if (['sent', 'accepted', 'rejected'].includes(selector.value) && (reference.value.trim().length < 2 || !proof.files.length)) {
            issue.textContent = 'Joignez la preuve et renseignez la référence externe.'; return;
          }
          busy = true;
          try {
            if (!receipt) {
              const evidence = proof.files[0] ? await uploadFile(proof.files[0], 'workflowAttachment', state.user.id) : null;
              receipt = { id: crypto.randomUUID(), version: item.version, state: selector.value, note: note.value.trim(),
                externalReference: reference.value.trim(), evidenceFileID: evidence?.id || null, confirmed: true };
            }
            await call(payrollPath + 'batches/' + encodeURIComponent(id) + '/state', { method: 'POST', body: receipt, operationID: receipt.id });
            busy = false; close(); toast('Décision enregistrée'); if (month.value === period) await draw();
          } catch (error) { issue.textContent = errorMessage(error); }
          finally { busy = false; }
        } }] : [] });
    } catch (error) { toast(errorMessage(error), 'error'); }
  }
  reload.addEventListener('click', draw);
  month.addEventListener('change', draw);
  if (hasAny('manageHR')) root.append(button('Ouvrir la feuille de paie du mois', { iconName: 'document', onClick: async () => {
    const { openPayrollWorksheet } = await import('./payroll-worksheet.js');
    return openPayrollWorksheet(month.value);
  } }));
  if (hasAny('manageHR')) root.append(button('Précontrôler un fichier DSN', { iconName: 'search', onClick: async () => {
    const { openDSNReview } = await import('./dsn-file-review.js');
    return openDSNReview(month.value);
  } }));
  root.append(h('p', { class: 'sq-inline-notice', text: 'Le lot contient les variables et leur suivi. La production des bulletins et la transmission de la DSN restent distinctes.' }),
    h('div', { class: 'form-row' }, field('Mois', month), reload), pane);
  await draw();
  return root;
}

async function departures() {
  const path = '/v1/workflows/completion/';
  const listing = h('div', { class:'stack' });
  const write = hasAny('manageHR');
  const root = h('div', { class:'sq-pane stack' }, pageHeader({ eyebrow:'Ressources humaines', title:'Départs',
    subtitle:'Préparez les transmissions, puis clôturez les dossiers habilités.',
    actions:write?[button('Préparer un départ', {kind:'primary',iconName:'add',onClick: create})]:[] }), listing);
  async function context(action) {
    return pages(path+'context?'+new URLSearchParams({action}));
  }
  async function create() {
    try {
      const current = await context('offboarding-create');
      const team = select('', [{value:'',label:'Choisir une personne'},...current.filter(row=>row.id!==state.user.id).map(row=>({value:row.id,label:row.title}))]);
      const owners = state.workspace?.team || [];
      const owner = select(state.user.id, owners.map(row=>({value:row.id,label:row.name || row.email})));
      const title = input('',{required:true,maxLength:240}), starts = input('', {type:'date',required:true});
      const note = textarea('',{rows:3,required:true,minLength:10,maxLength:4000});
      let receipt = null, busy=false;
      const feedback = h('p',{role:'status'});
      for(const field of [team,owner,title,starts,note])field.addEventListener('change',()=>receipt=null);
      modal({title:'Préparer le départ',content:h('div',{class:'stack'},field('Membre',team),field('Responsable',owner),
        field('Titre',title),field('Début de transmission',starts),field('Note',note),feedback),beforeClose:()=>!busy,
        actions:[{label:'Préparer le dossier',kind:'primary',icon:'check',onClick:async close=>{
          if(busy||![title,starts,note].every(control=>control.reportValidity()))return;
          const member=current.find(row=>row.id===team.value);
          if(!member||!owner.value||note.value.trim().length<10){feedback.textContent='Choisissez le membre, le responsable et renseignez la note.';return;}
          busy=true;
          try{
            receipt ||= {commandID:crypto.randomUUID(),id:member.id,version:member.version,title:title.value.trim(),ownerID:owner.value,
              startsAt:new Date(starts.value+'T12:00:00Z').toISOString(),note:note.value.trim()};
            await call(path+'offboarding-create',{method:'POST',body:receipt,operationID:receipt.commandID});
            busy=false;close();toast('Dossier de départ préparé');await draw();
          }catch(error){feedback.textContent=errorMessage(error);}
          finally{busy=false;}
        }}]});
    } catch (error) { toast(errorMessage(error),'error'); }
  }
  async function edit(row) {
    const { getSpecialized } = await import('../api.js');
    try {
      row=await getSpecialized('onboarding-plans',row.id);
      const steps=(row.data.steps||[]).map(label=>{
        const choice=h('input',{type:'checkbox',checked:(row.data.completedSteps||[]).includes(label),disabled:!write||row.status==='completed'});
        return {label,choice};
      });
      const note=textarea('',{rows:3,required:true,minLength:10,maxLength:4000}),feedback=h('p',{role:'status'});
      let busy=false;
      const change=async (action,close)=>{
        if(busy||!note.reportValidity()||note.value.trim().length<10)return;
        if(action==='offboarding-close'&&!await confirmDialog({title:'Clôturer et désactiver le compte ?',message:'Les droits et sessions du membre seront révoqués.',danger:true}))return;
        busy=true;
        const id=crypto.randomUUID();
        try{
          await call(path+action,{method:'POST',operationID:id,body:{commandID:id,id:row.id,version:row.version,note:note.value.trim(),
            ...(action==='offboarding-close'?{confirmed:true}:{completedSteps:steps.filter(step=>step.choice.checked).map(step=>step.label)})}});
          busy=false;close();await draw();toast('Suivi de départ enregistré');
        }catch(error){feedback.textContent=errorMessage(error);}
        finally{busy=false;}
      };
      const editable=write&&row.status!=='completed';
      const closable=editable&&steps.length===5&&steps.every(step=>step.choice.checked)&&hasAny('manageTeam')&&hasAny('manageOrganization');
      modal({title:row.title,content:h('div',{class:'stack'},...steps.map(step=>field(step.label,step.choice)),
        editable?field('Note de suivi',note):null,feedback),beforeClose:()=>!busy,actions:editable?[
        {label:'Enregistrer les transmissions',kind:'primary',icon:'check',onClick:close=>change('offboarding-checklist',close)},
        ...(closable?[{label:'Clôturer et désactiver',kind:'danger',onClick:close=>change('offboarding-close',close)}]:[])
      ]:[]});
    }catch(error){toast(errorMessage(error),'error');}
  }
  async function draw(){
    const {listSpecialized}=await import('../api.js');
    const rows=(await listSpecialized('onboarding-plans')).filter(row=>row.data?.lifecycleKind==='offboarding');
    listing.replaceChildren(dataTable({rows,name:'hr-departures',columns:[{id:'title',label:'Dossier'},
      {id:'status',label:'État',value:row=>labelFor(row.status)},{id:'startsAt',label:'Début de transmission',value:row=>formatDate(row.data?.startsAt)}],onOpen:edit}));
  }
  await draw();
  return root;
}

export async function renderHumanResources(id) {
  if (id === 'human-resources') return landing();
  if (id === 'employer-france') return employer();
  if (id === 'payroll') return payroll();
  if (id === 'employee-departure') return departures();
  const mappings = {
    'independent-activity': ['finance', 'independent-return'],
    'external-contractors': ['suppliers', 'independent-assignment'],
    'staff-planning': ['hr', 'staff-shift'],
    'hr-documents': ['hr', 'document'],
    'employee-arrival': ['hr', 'onboarding']
  };
  const page = hrPages.find(p => p.id === id);
  const target = mappings[id];
  if (page && target) return renderDossiers(target[0], { kind: target[1], title: page.title, fixed: true });
  return null;
}
