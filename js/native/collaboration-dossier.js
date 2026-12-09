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

export function previewCollaboration(detail, answers) {
  const print = h('article', { class: 'squad-collaboration-print' },
    h('header', {}, h('img', { src:'/assets/squaredgroup-logo.png', alt:'', width:35, height:35 }),
      h('div', {}, h('strong', { text:'Squad' }), h('div', { text:'Squared Group' }))),
    h('h1', { text: 'Dossier de collaboration' }),
    h('p', { class: 'squad-paper-meta', text: detail.name + ' · ' + detail.reference + ' · ' + formatDate(detail.receivedAt) }),
    ...answers.map(({section,question,answer}) => h('section', {}, h('small', { text:section }),
      h('h2', { text:question }), h('p', { text:answer }))));
  return modal({ title:'Aperçu A4', wide:true, className:'squad-collaboration-preview', content:print,
    actions:[{ label:'Imprimer', kind:'primary', icon:'document', onClick:() => window.print() }] });
}
