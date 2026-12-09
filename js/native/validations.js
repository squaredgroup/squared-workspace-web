import { state } from '../store.js';
import { listCoreDomain } from '../api.js';
import { h, field, select, pageHeader, emptyState, errorMessage, button } from '../ui.js';
import { dayKey, normalize, valueOf, titleOf, isFinished } from '../focus-model.js';
import { recordList } from '../focus-records.js';

export async function renderValidations(page = 'pending') {
  let records = [];
  const host = h('div', { class: 'stack', 'aria-live': 'polite' });
  const control = select('', [{ value: '', label: 'Toutes les échéances' },
    { value:'today', label:'Aujourd’hui' }, { value:'late', label:'En retard' }, { value:'upcoming', label:'À venir' }]);
  const search = h('input', { type:'search', placeholder:'Rechercher une validation…', 'aria-label':'Rechercher une validation' });
  const reload = async () => {
    try { records = await listCoreDomain('validations'); draw(); }
    catch (error) { host.replaceChildren(emptyState('Validations indisponibles', errorMessage(error), 'warning')); }
  };
  function draw() {
    const timeZone = state.settings?.timezone || 'Europe/Paris';
    const today = dayKey(new Date(), timeZone);
    const archived = new Set((state.workspace?.intelligence?.archivedEntityIDs || []).map(id => id.toLowerCase()));
    const query = normalize(search.value);
    const rows = records.filter(record => {
      if (archived.has(record.id.toLowerCase()) ||
          (page === 'history' ? !isFinished(record) : isFinished(record))) return false;
      if (query && !normalize([titleOf(record), valueOf(record,'project'), valueOf(record,'status')].join(' ')).includes(query)) return false;
      const date = dayKey(valueOf(record, 'dueAt', 'due_at'), timeZone);
      const legacy = normalize(valueOf(record,'dueDate'));
      if (control.value === 'today') return date ? date === today : legacy.includes('aujourd');
      if (control.value === 'late') return date ? date < today : legacy.includes('retard');
      if (control.value === 'upcoming') return valueOf(record,'status') === 'pending' && Boolean(date && date > today);
      return true;
    });
    host.replaceChildren(recordList('validations', rows, reload, { writable:false }));
  }
  control.addEventListener('change', draw);
  search.addEventListener('input', draw);
  const root = h('div', { class:'sq-pane stack' }, pageHeader({ eyebrow:'Projets', title:page === 'history' ? 'Historique des validations' : 'Validations',
    subtitle:'Ouvrez une fiche pour consulter le livrable et traiter sa décision.',
    actions:[button('Actualiser', { iconName:'sync', onClick:reload })] }),
    h('div',{class:'form-row'},field('Recherche',search),field('Échéance',control)),host);
  await reload();
  return root;
}
