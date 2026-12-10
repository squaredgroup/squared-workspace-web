import { state, setRoute } from '../store.js';
import { listSpecialized } from '../api.js';
import { h, field, select, button, modal, toast, errorMessage, formatDate } from '../ui.js';
import { call, pages } from './api.js';
import { hasAny, scope } from './components.js';
import { openDossier } from './dossiers.js';
import { openSpecializedRecord, openSupplier } from './record-links.js';

const path = '/v1/people/collaboration-cases/';
const dossier = '/v1/workflows/dossiers/suppliers';
const same = (a,b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const options = (values, placeholder) => [{ value:'', label:placeholder }, ...values.map(value => ({ value:value.id, label:value.title }))];

export function collaborationPreparation(detail) {
  const panel = h('section', { class: 'native-panel stack' }, h('h3', { text: 'Prestataire, engagement et mission' }));
  const body = h('div', { class: 'stack' });
  const control = button('Charger le suivi fournisseur', { iconName: 'wallet' });
  const owner = scope();
  const endpoint = path + encodeURIComponent(detail.id) + '/preparation';
  control.addEventListener('click', async () => {
    control.disabled = true;
    try {
      const [links, suppliers, catalog, agreements, assignments] = await Promise.all([
        call(endpoint), listSpecialized('suppliers'), call(dossier + '/catalog'),
        pages(dossier + '?kind=agreement'), pages(dossier + '?kind=independent-assignment')
      ]);
      if (scope() !== owner) return;
      const supplier = select(links.supplier || '', options(suppliers, 'Choisir le prestataire'));
      const agreement = select('', []), assignment = select('', []);
      const feedback = h('div', { role: 'status' }), external = h('div', { class: 'stack' });
      const linkActions = h('div', { class: 'sq-operation-actions' });
      const setOptions = (select, list, selected, title) => {
        select.replaceChildren(...options(list.filter(row => row.state !== 'cancelled' && same(row.fields?.supplierID, supplier.value)), title)
          .map(item => h('option', { value: item.value, text: item.label })));
        select.value = selected || '';
      };
      const draw = () => {
        setOptions(agreement, agreements, links.agreement, 'Sans engagement');
        setOptions(assignment, assignments, links.assignment, 'Sans mission');
        const frozen = detail.state === 'archived' || !catalog.canWrite;
        supplier.disabled = frozen || !!links.agreement || !!links.assignment;
        agreement.disabled = frozen || !!links.agreement || !supplier.value;
        assignment.disabled = frozen || !!links.assignment || !supplier.value;
        linkActions.replaceChildren();
        if (links.supplier) linkActions.append(button('Ouvrir le prestataire', { iconName: 'users', onClick: () => openSupplier(links.supplier) }));
        for (const [kind, id, label] of [['agreement', links.agreement, 'Ouvrir l’engagement'], ['independent-assignment', links.assignment, 'Ouvrir la mission']]) {
          const definition = catalog.definitions.find(item => item.kind === kind);
          if (!id || !definition) continue;
          linkActions.append(button(label, { iconName: 'document', onClick: () => openDossier('suppliers', {id}, definition, catalog.canWrite) }));
        }
        if (links.assignment && hasAny('viewFinance','manageFinance')) linkActions.append(button('Retrouver la facture et le règlement', { iconName: 'wallet', onClick: async event => {
          const button = event.currentTarget;
          button.disabled = true;
          try {
            const response = await call(dossier + '/' + encodeURIComponent(links.assignment));
            const fields = response.item?.fields || {};
            if (!fields.invoiceReference) throw Error('Renseignez la référence de la facture dans la mission.');
            const bills = (await listSpecialized('supplier-bills')).filter(row => same(row.data?.supplierID, links.supplier) && same(row.data?.reference, fields.invoiceReference));
            const payments = bills.length && fields.paymentReference ? (await listSpecialized('payments')).filter(row =>
              bills.some(bill => same(row.data?.supplierBillID, bill.id)) && same(row.data?.reference, fields.paymentReference)) : [];
            if (owner !== scope()) return;
            external.replaceChildren(...[...bills.map(row => button('Facture · ' + row.title, { iconName: 'document', onClick: () => openSpecializedRecord('supplier-bills', row.id) })),
              ...payments.map(row => button('Règlement · ' + row.title, { iconName: 'wallet', onClick: () => openSpecializedRecord('payments', row.id) }))]);
            if (!external.children.length) external.textContent = 'Aucune pièce accessible ne correspond aux références de la mission.';
          } catch (error) { external.textContent = errorMessage(error); }
          finally { button.disabled = false; }
        } }));
      };
      const save = button('Enregistrer les liens', { kind: 'primary', iconName: 'check', onClick: async () => {
        if (!supplier.value || save.disabled) return;
        save.disabled = true;
        try {
          const updated = await call(endpoint, { method: 'POST', body: { supplier: supplier.value, agreement: agreement.value || null,
            assignment: assignment.value || null, version: links.version } });
          Object.assign(links, updated); draw(); feedback.textContent = 'Liens enregistrés.';
        } catch (error) { feedback.textContent = errorMessage(error); }
        finally { save.disabled = false; }
      } });
      supplier.addEventListener('change', draw);
      draw();
      body.replaceChildren(field('Prestataire', supplier), field('Engagement', agreement), field('Première mission', assignment),
        catalog.canWrite && detail.state !== 'archived' ? save : null, feedback, linkActions, external);
    } catch (error) { body.textContent = errorMessage(error); }
    finally { control.disabled = false; }
  });
  panel.append(control, body);
  return panel;
}

const collaborationChoices = new Map([
  ['Qu’est-ce qui vous amène ?', new Set(['Où avez-vous eu l’occasion d’agir ?', 'Que cherchez-vous chez Squared Group ?'])],
  ['Qu’aimeriez-vous explorer ?', new Set(['Choisissez de une à trois pistes'])],
  ['Qu’est-ce qui vous aiderait à tenir dans la durée ?', new Set(['Qu’attendez-vous d’une collaboration ?'])]
]);

export function previewCollaboration(detail) {
  const editions = [
    { value:'working', label:'Version de travail' },
    { value:'original', label:'Soumission d’origine' }
  ];
  const edition = select('working', editions);
  const paper = h('article', { class:'squad-collaboration-print squad-people-paper', 'aria-label':'Questionnaire de collaboration, format A4' });
  const corrections = new Map((detail.answerCorrections || []).map(item => [item.index, item]));

  function drawPaper() {
    const sections = [];
    detail.answers.forEach((item, index) => {
      let section = sections.at(-1);
      if (!section || section.title !== item.section) {
        section = { title:item.section, rows:[] };
        sections.push(section);
      }
      const correction = edition.value === 'working' ? corrections.get(index) : null;
      const value = correction?.answer ?? item.answer;
      const separated = value.split(correction ? '\n' : ' · ');
      const list = collaborationChoices.get(item.section)?.has(item.question) && separated.length > 1 &&
        (correction || separated.every(Boolean));
      section.rows.push(h('div', { class:'squad-people-paper-answer' }, h('h3', { text:item.question }),
        list ? h('ul', {}, ...separated.filter(Boolean).map(text => h('li', { text }))) : h('p', { text:value.trim() || '—' }),
        correction ? h('small', { class:'squad-people-paper-attribution',
          text:`Corrigée par ${correction.actorName ?? 'un membre Squad'} · ${formatDate(correction.createdAt)}` }) : null));
    });
    const date = new Date(detail.receivedAt);
    const received = Number.isNaN(date.valueOf()) ? formatDate(detail.receivedAt, { dateOnly:true }) :
      new Intl.DateTimeFormat('fr-FR', { dateStyle:'long' }).format(date);
    paper.replaceChildren(
      h('header', {}, h('strong', { text:'Squad / Squared Group' }), h('span', { text:editions.find(item => item.value === edition.value).label })),
      h('h1', { text:'Questionnaire de collaboration' }),
      h('p', { class:'squad-people-paper-reference', text:detail.reference }),
      h('div', { class:'squad-people-paper-meta' }, h('strong', { text:detail.name || '—' }),
        h('span', { text:detail.email || '—' }), h('span', { text:`Reçu le ${received}` })),
      ...sections.map(section => h('section', {}, h('h2', { text:section.title || 'Autres réponses' }), ...section.rows)),
      ...(!sections.length ? [h('p', { text:'Aucune réponse enregistrée.' })] : []),
      h('footer', { text:detail.reference }));
  }

  edition.addEventListener('change', drawPaper);
  drawPaper();
  return modal({ title:'Aperçu A4', wide:true, className:'squad-collaboration-preview',
    content:h('div', { class:'squad-people-paper-viewer' },
      h('div', { class:'squad-people-paper-controls' }, field('Version du formulaire', edition)), paper),
    actions:[{ label:'Imprimer ou enregistrer en PDF…', kind:'primary', icon:'document', onClick:() => window.print() }] });
}
