import { getSpecialized } from '../api.js';
import { h, button, modal, toast, errorMessage } from '../ui.js';
import { hasAny, displayValue, textOf } from './components.js';

export async function openSpecializedRecord(kind, id, { after = null } = {}) {
  try {
    const row = await getSpecialized(kind, id);
    const context = h('div', { class: 'stack' }, displayValue(row.data || {}));
    const permissions = { suppliers: 'manageSuppliers', 'supplier-bills': 'manageFinance', leads: 'manageSales' };
    if (hasAny(permissions[kind] || '')) context.append(button('Modifier la fiche', { iconName: 'edit', onClick: async () => {
      const { specializedForm } = await import('../modules/data.js');
      close();
      specializedForm(kind, row, after || (() => Promise.resolve()));
    } }));
    const { close } = modal({ title: textOf(row), content: context, wide: true });
    return row;
  } catch (error) { toast(errorMessage(error), 'error'); return null; }
}

export const openSupplier = id => openSpecializedRecord('suppliers', id);

export async function commercialJourney(kind, id, { beforeOpen = () => {} } = {}) {
  const { call } = await import('./api.js');
  const data = await call('/v1/workflows/commercial-context/' + encodeURIComponent(kind) + '/' + encodeURIComponent(id));
  const links = (data.items || []).filter(row => row.kind !== kind || row.id !== id);
  const section = h('section', { class: 'native-panel stack' }, h('h3', { text: 'Parcours commercial et financier' }));
  if (!links.length) section.append(h('p', { class: 'muted', text: 'Aucune autre fiche reliée accessible.' }));
  for (const row of links) section.append(button((row.label ? row.label + ' · ' : '') + row.title, {
    iconName: 'ArrowRight', onClick: async () => {
      beforeOpen();
      if (['clients', 'projects'].includes(row.kind)) {
        const { openRecord } = await import('../focus-records.js');
        return openRecord(row.kind, row.id);
      }
      if (['quotes', 'invoices'].includes(row.kind)) {
        const { openFinancialDetail } = await import('./finance.js');
        return openFinancialDetail(row.kind, row);
      }
      return openSpecializedRecord(row.kind, row.id);
    }
  }));
  if (data.limitedKinds?.length) section.append(h('p', { class: 'muted', text: 'Le serveur limite le nombre de fiches par étape.' }));
  return section;
}
