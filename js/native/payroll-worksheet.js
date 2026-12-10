import { actions, button, card, downloadBlob, errorBox, field, h, hasAny, input, modal, scope, stack } from './operation-kit.js';
import { LocalVault } from './offline-vault.js';

const fields = [
  ['base', 'Salaire de base'],
  ['bonus', 'Primes et autres éléments du brut', true],
  ['absence', 'Retenues sur le brut', true],
  ['employee', 'Total des cotisations salariales'],
  ['employer', 'Total des cotisations patronales'],
  ['taxable', 'Net imposable vérifié'],
  ['withholding', 'Prélèvement à la source vérifié'],
  ['reimbursements', 'Remboursements nets', true]
];
const euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

export async function openPayrollWorksheet(period) {
  if (!hasAny('manageHR') || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return;
  const owner = scope(), vault = new LocalVault(), key = 'payroll-worksheet-v1-' + period;
  const reference = input('', { maxLength: 200 });
  const result = stack(), feedback = h('div', { role: 'status' });
  const controls = new Map(fields.map(([id]) => [id, input('', { inputMode: 'decimal', maxLength: 32 })]));
  let loaded = false, saving = false;
  const calculateButton = button('Calculer les totaux', { iconName: 'check', kind: 'primary', onClick: calculate });
  const saveButton = button('Enregistrer le brouillon local', { iconName: 'document', onClick: persist });
  const all = [reference, ...controls.values(), calculateButton, saveButton];
  all.forEach(control => { control.disabled = true; });
  const valid = () => scope() === owner && hasAny('manageHR');
  const dialog = modal({ title: 'Feuille de paie de travail', subtitle: period + ' · Montants mensuels en euros', wide: true,
    content: stack(h('p', { class: 'sq-inline-notice', text: 'Saisissez vos montants vérifiés pour calculer le brut, le net versé et le coût employeur. Le document produit est une feuille de travail.' }),
      card('Éléments du mois', '', stack(field('Référence interne du dossier', reference),
        ...fields.map(([id, title, optional]) => {
          controls.get(id).placeholder = optional ? 'Facultatif' : 'Saisir 0 si aucun montant';
          return field(title, controls.get(id));
        }))), actions(calculateButton, saveButton), feedback, result) });
  for (const control of controls.values()) control.addEventListener('input', () => { result.replaceChildren(); feedback.textContent = ''; });
  reference.addEventListener('input', () => { feedback.textContent = ''; });

  function amounts() {
    return Object.fromEntries(fields.map(([id, label, optional]) => {
      const raw = controls.get(id).value.trim().replace(',', '.');
      if (!raw && optional) return [id, 0];
      if (!/^[0-9]{1,7}(\.[0-9]{1,2})?$/.test(raw)) throw Error(label + ' · indiquez un montant positif ou nul avec deux décimales au plus.');
      const [integral, decimals = ''] = raw.split('.');
      return [id, Number(integral) * 100 + Number(decimals.padEnd(2, '0'))];
    }));
  }
  function calculate() {
    if (!loaded || !valid()) return;
    result.replaceChildren();
    feedback.textContent = '';
    try {
      const values = amounts();
      const gross = values.base + values.bonus - values.absence;
      const beforeTax = gross - values.employee + values.reimbursements;
      if (gross < values.employee || beforeTax < values.withholding)
        throw Error('Les retenues produisent un brut ou un net versé négatif. Vérifiez les montants.');
      const lines = [
        ['Brut du mois', gross],
        ['Net imposable saisi', values.taxable],
        ['Net avant impôt, remboursements inclus', beforeTax],
        ['Net à verser', beforeTax - values.withholding],
        ['Coût calculé, remboursements inclus', gross + values.employer + values.reimbursements]
      ];
      result.replaceChildren(card('Totaux de la feuille de travail', '', stack(
        ...lines.map(([label, amount]) => h('p', {}, label + ' · ', h('strong', { text: euro.format(amount / 100) }))),
        button('Exporter la feuille de travail CSV', { iconName: 'download', onClick: () => {
          if (!valid()) return;
          const entries = [...fields.map(([id, label]) => [label, values[id]]), ...lines];
          const text = [['Feuille de travail', 'Paie mensuelle'], ['Période', period], ['Référence', reference.value],
            ['Élément', 'Montant EUR'], ...entries.map(([label, amount]) => [label, (amount / 100).toFixed(2).replace('.', ',')])]
            .map(row => row.map(value => '"' + (/^[\s]*[=+\-@]/.test(value) ? "'" + value : value).replaceAll('"', '""') + '"').join(';')).join('\r\n');
          downloadBlob(new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' }), 'feuille-paie-' + period + '.csv');
        } }))));
    } catch (error) { feedback.replaceChildren(errorBox(error)); }
  }
  async function persist() {
    if (!loaded || !valid() || saving) return;
    saving = true;
    all.forEach(control => { control.disabled = true; });
    try {
      if (new TextEncoder().encode(reference.value).length > 200) throw Error('La référence dépasse la longueur prévue.');
      await vault.put(key, { reference: reference.value, amounts: Object.fromEntries([...controls].map(([id, control]) => [id, control.value])) });
      if (valid()) feedback.textContent = 'Brouillon chiffré sur cet appareil.';
    } catch (error) { if (valid()) feedback.replaceChildren(errorBox(error)); }
    finally { saving = false; if (valid()) all.forEach(control => { control.disabled = false; }); }
  }
  try {
    const draft = await vault.get(key);
    if (!valid()) return dialog;
    if (draft) {
      reference.value = draft.reference || '';
      for (const [id, control] of controls) control.value = draft.amounts?.[id] || '';
    }
    loaded = true;
    all.forEach(control => { control.disabled = false; });
  } catch (error) { if (valid()) feedback.replaceChildren(errorBox(error)); }
  return dialog;
}
