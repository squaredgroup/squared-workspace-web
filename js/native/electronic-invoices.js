import { platformApplication } from './platform-application.js';
import { state, setRoute } from '../store.js';
import { listSpecialized, uploadFile, saveSpecialized } from '../api.js';
import { h, field, select, input, button, pageHeader, modal, toast, emptyState, errorMessage, formatDate } from '../ui.js';
import { call } from './api.js';
import { modal as scopedModal } from './operation-kit.js';
import { hasAny, scope, dataTable, downloadBlob, textOf } from './components.js';

const base = '/v1/workflows/finance/electronic-invoicing/';
const equals = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const byReference = (row, bill) => equals(bill.data?.legalEntityID, row.legalEntityID)
  && equals(bill.data?.supplierID, row.supplierID)
  && equals(String(bill.data?.reference || '').trim(), row.reference);
const choices = (rows, label) => [{ value: '', label }, ...rows.map(row => ({ value: row.id, label: textOf(row) }))];
const issue = error => h('p', { class: 'inline-error', role: 'alert', text: errorMessage(error) });
const section = (title, ...children) => h('section', { class: 'native-panel stack' }, h('h2', { text: title }), ...children);
const xmlType = 'application/xml';
const basic = 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2';
const aggregates = 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2';
const ram = 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100';
const udt = 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100';
const children = (node, ns, name) => [...(node?.children || [])].filter(p => p.localName === name && p.namespaceURI === ns);
const child = (node, ns, name) => children(node, ns, name)[0];
const value = (node, ns, name) => child(node, ns, name)?.textContent.trim() || '';
const utcDate = raw => {
  const match = raw.match(/^(\d{4})-?(\d{2})-?(\d{2})$/);
  if (!match) return null;
  const day = match.slice(1).join('-');
  const date = new Date(day + 'T00:00:00Z');
  return !Number.isNaN(+date) && date.toISOString().slice(0, 10) === day ? date.toISOString() : null;
};
function monetary(nodes, currency) {
  const matching = nodes.filter(node => !node.hasAttribute('currencyID') || node.getAttribute('currencyID') === currency);
  if (matching.length !== 1 || !/^[0-9]+(?:\.[0-9]+)?$/.test(matching[0].textContent.trim())) return null;
  const amount = Number(matching[0].textContent);
  return Number.isFinite(amount) && amount >= 0 && amount <= 1e9 ? { amount, currency } : null;
}
async function inspect(blob, expected = '') {
  if (!blob.size || blob.size > 10_000_000) throw Error('Choisissez un XML UTF-8 de moins de 10 Mo.');
  const bytes = await blob.arrayBuffer();
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(text)) throw Error('Ce fichier XML contient une déclaration externe non acceptée.');
  if (expected) {
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
    if (hash !== expected) throw Error('Le fichier reçu ne correspond plus à son empreinte.');
  }
  const doc = new DOMParser().parseFromString(text, xmlType);
  const root = doc.documentElement;
  if (!root || doc.querySelector('parsererror')) throw Error('Le XML est illisible.');
  let reference, format, type, issueDate, dueDate, currency, totals;
  if (['Invoice', 'CreditNote'].includes(root.localName) &&
      root.namespaceURI === 'urn:oasis:names:specification:ubl:schema:xsd:' + root.localName + '-2') {
    format = 'UBL';
    reference = value(root, basic, 'ID');
    type = root.localName === 'Invoice' ? value(root, basic, 'InvoiceTypeCode') : '';
    currency = value(root, basic, 'DocumentCurrencyCode');
    issueDate = value(root, basic, 'IssueDate');
    dueDate = value(root, basic, 'DueDate');
    const header = child(root, aggregates, 'LegalMonetaryTotal');
    totals = [children(header, basic, 'TaxExclusiveAmount'),
      children(root, aggregates, 'TaxTotal').flatMap(node => children(node, basic, 'TaxAmount')),
      children(header, basic, 'TaxInclusiveAmount'), children(header, basic, 'PayableAmount')];
  } else if (root.localName === 'CrossIndustryInvoice' &&
      root.namespaceURI === 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100') {
    format = 'CII';
    const exchanged = child(root, root.namespaceURI, 'ExchangedDocument');
    const transaction = child(root, root.namespaceURI, 'SupplyChainTradeTransaction');
    const settlement = child(transaction, ram, 'ApplicableHeaderTradeSettlement');
    const header = child(settlement, ram, 'SpecifiedTradeSettlementHeaderMonetarySummation');
    const getDay = node => {
      const field = child(node, udt, 'DateTimeString');
      return field?.getAttribute('format') === '102' ? field.textContent.trim() : '';
    };
    reference = value(exchanged, ram, 'ID');
    type = value(exchanged, ram, 'TypeCode');
    currency = value(settlement, ram, 'InvoiceCurrencyCode');
    issueDate = getDay(child(exchanged, ram, 'IssueDateTime'));
    dueDate = getDay(child(child(settlement, ram, 'SpecifiedTradePaymentTerms'), ram, 'DueDateDateTime'));
    totals = ['TaxBasisTotalAmount', 'TaxTotalAmount', 'GrandTotalAmount', 'DuePayableAmount'].map(name => children(header, ram, name));
  }
  if (!reference || reference.length > 150) throw Error('Le document doit être une facture UBL ou CII portant une référence.');
  const [subtotal, taxTotal, total, balanceDue] = totals.map(nodes => /^[A-Z]{3}$/.test(currency) ? monetary(nodes, currency) : null);
  const issuedAt = utcDate(issueDate);
  const dueAt = utcDate(dueDate);
  return { reference, format, draft: type === '380' && issuedAt && dueAt && subtotal && taxTotal && total && balanceDue
    ? { issuedAt, dueAt, subtotal, taxTotal, total, balanceDue } : null };
}

async function verifiedFile(id, expected) {
  const blob = (await call('/v1/files/' + encodeURIComponent(id) + '/content', { responseType: 'blob' })).blob;
  if (expected) {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
    const hash = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
    if (hash !== expected) throw Error('Le fichier reçu ne correspond plus à son empreinte.');
  }
  return blob;
}

async function invoiceAttachment(file) {
  const isPDF = /[.]pdf$/i.test(file.name);
  if (!isPDF) return { xml: file, isPDF };
  if (!file.size || file.size > 25_000_000) throw Error('Choisissez un PDF de 25 Mo maximum.');
  const original = new File([await file.arrayBuffer()], file.name, { type: 'application/pdf' });
  const { openPDF } = await import('../pdf-reader.js');
  const opened = await openPDF(original);
  try {
    const attachments = await opened.document.getAttachments();
    const matches = [...(attachments || new Map())].filter(([, entry]) => entry.filename.toLowerCase() === 'factur-x.xml');
    if (!matches.length) throw Error('Aucune pièce factur-x.xml dans ce PDF.');
    if (matches.length !== 1) throw Error('Le PDF contient plusieurs pièces factur-x.xml.');
    const [key, entry] = matches[0];
    const bytes = entry.content ?? await opened.document.getAttachmentContent(key);
    if (!bytes?.length || bytes.length > 10_000_000) throw Error('La pièce XML est vide ou dépasse 10 Mo.');
    return { xml: new File([bytes], 'factur-x.xml', { type: xmlType }), isPDF, original };
  } finally { await opened.destroy(); }
}

export async function renderIncomingInvoices() {
  const owner = scope();
  const canWrite = hasAny('manageFinance');
  const [entities, suppliers, initialBills] = await Promise.all([
    listSpecialized('legal-entities'), listSpecialized('suppliers'), canWrite ? listSpecialized('supplier-bills') : Promise.resolve([])
  ]);
  let bills = initialBills, rows = [], cursor = '', reading = false, importPending = null, stagedImport = null, loadGeneration = 0;
  const pane = h('div', { class: 'sq-pane stack' }, pageHeader({ eyebrow: 'Finance', title: 'Factures électroniques reçues',
    subtitle: 'Enregistrez les XML UBL ou CII reçus et rapprochez-les en comptabilité fournisseurs.' }));
  const entity = select(entities.length === 1 ? entities[0].id : '', choices(entities, 'Choisir une entité'));
  const supplier = select('', []);
  const file = h('input', { type: 'file', accept: '.xml,.pdf,application/xml,text/xml,application/pdf' });
  const result = h('div', { class: 'stack', 'aria-live': 'polite' });
  const search = input('', { type: 'search', placeholder: 'Référence ou fournisseur' });
  const matchFilter = select('all', [{ value: 'all', label: 'Toutes les factures chargées' },
    { value: 'pending', label: 'À rapprocher' }, { value: 'linked', label: 'Factures reliées' }]);
  const feedback = h('div', { role: 'status' });
  const add = button('Enregistrer cet import', { kind: 'primary', iconName: 'check' });
  const form = section('Enregistrer une facture reçue', field('Fournisseur', supplier), field('Fichier XML ou PDF Factur-X', file),
    h('p', {text: 'Pour Factur-X, le registre conserve le PDF d’origine et la pièce XML embarquée.'}), add, feedback);
  const drawForm = () => {
    const selected = supplier.value;
    supplier.replaceChildren(...choices(suppliers.filter(row => !row.data?.legalEntityID || equals(row.data.legalEntityID, entity.value)), 'Choisir le fournisseur')
      .map(row => h('option', { value: row.value, text: row.label })));
    if ([...supplier.options].some(option => option.value === selected)) supplier.value = selected;
    form.hidden = !entity.value || !canWrite;
    drawControls();
  };
  const drawControls = () => { add.disabled = !entity.value || !supplier.value || !file.files.length || reading; };

  async function load(more = false) {
    const generation = ++loadGeneration;
    const entityID = entity.value;
    if (!more) { rows = []; cursor = ''; }
    if (!entityID) { draw(); return; }
    result.setAttribute('aria-busy', 'true');
    try {
      const query = new URLSearchParams({ entityID, ...(more && cursor ? { cursor } : {}) });
      const value = await call(base + 'incoming?' + query);
      if (generation !== loadGeneration || scope() !== owner) return;
      rows = [...new Map([...rows, ...(value.items || [])].map(row => [row.id, row])).values()];
      cursor = value.nextCursor || '';
      draw();
    } catch (error) {
      if (generation === loadGeneration && scope() === owner) result.replaceChildren(issue(error), button('Réessayer', { onClick: () => load() }));
    } finally { if (generation === loadGeneration) result.removeAttribute('aria-busy'); }
  }

  function detail(row) {
    const related = bills.filter(bill => byReference(row, bill));
    const options = choices(related, 'Sans lien');
    if (row.billID && !related.some(bill => equals(bill.id, row.billID))) {
      options.push({value: row.billID, label: 'Rapprochement actuel'});
    }
    const links = select(row.billID || '', options);
    const alert = h('div', { role: 'status' });
    const details = h('div', { class: 'stack' },
      h('p', { text: row.format + ' · ' + formatDate(row.importedAt) }),
      h('p', { text: 'SHA-256 ' + row.sha256, class: 'squad-digest' }),
      button('Télécharger le XML enregistré', { iconName: 'download', onClick: async () => {
        try {
          const blob = await verifiedFile(row.artifactFileID, row.sha256);
          if (scope() === owner) downloadBlob(blob, row.reference.replace(/[^\p{L}\p{N}._-]+/gu, '-') + '.xml');
        }
        catch (error) { alert.replaceChildren(issue(error)); }
      } }), alert);
    if (row.originalPDFFileID) {
      details.append(h('p', { text: 'Empreinte du PDF · ' + row.originalPDFSHA256, class: 'squad-digest' }),
        button('Télécharger le PDF Factur-X d’origine', { iconName: 'download', onClick: async () => {
          try {
            const blob = await verifiedFile(row.originalPDFFileID, row.originalPDFSHA256);
            if (scope() === owner) downloadBlob(blob, row.reference.replace(/[^\p{L}\p{N}._-]+/gu, '-') + '.pdf');
          } catch (error) { if (scope() === owner) alert.replaceChildren(issue(error)); }
        } }));
    }
    if (canWrite) {
      details.append(field('Facture fournisseur correspondante', links));
      if (!related.length && !row.billID) details.append(button('Préparer une facture fournisseur', { iconName: 'add', onClick: async event => {
        const control = event.currentTarget;
        control.disabled = true;
        try {
          const info = await inspect(await verifiedFile(row.artifactFileID), row.sha256);
          if (!info.draft || info.reference !== row.reference || info.format !== row.format) {
            throw Error('Les informations du XML ne permettent pas un préremplissage fiable. Utilisez la pièce en comptabilité fournisseurs.');
          }
          if (scope() !== owner) return;
          close();
          draftBill(row, info.draft);
        } catch (error) { alert.replaceChildren(issue(error)); }
        finally { control.disabled = false; }
      } }));
      details.append(button('Ouvrir la comptabilité fournisseurs', { iconName: 'wallet', onClick: () => { close(); setRoute('finance', 'comptabilite'); } }));
    }
    const { close } = modal({ title: row.reference, content: details,
      actions: canWrite ? [{ label: 'Enregistrer le rapprochement', kind: 'primary', icon: 'check', onClick: async () => {
        if ((links.value || null) === row.billID) return;
        try {
          await call(base + 'incoming/' + encodeURIComponent(row.id) + '/match', { method: 'POST',
            body: { version: row.version, billID: links.value || null }, operationID: crypto.randomUUID() });
          close(); await load();
        } catch (error) { alert.replaceChildren(issue(error)); }
      } }] : [] });
  }

  function draftBill(row, draft) {
    const id = crypto.randomUUID();
    let writing = false;
    const currency = draft.total.currency;
    const title = input(row.reference, { required: true, maxLength: 240 });
    const issued = input(draft.issuedAt.slice(0, 10), { type: 'date', required: true });
    const due = input(draft.dueAt.slice(0, 10), { type: 'date', required: true });
    const alert = h('div', { role: 'status' });
    const sums = [['subtotal', 'Montant HT'], ['taxTotal', 'TVA'], ['total', 'Montant TTC'], ['balanceDue', 'Montant à payer']]
      .map(([key, label]) => [key, label, input(draft[key].amount, { type: 'number', min: 0, max: 1e9, step: 'any', required: true })]);
    const body = h('div', { class: 'stack' }, h('p', { text: 'Vérifiez les dates et montants lus dans la pièce.' }),
      field('Titre', title), field('Date d’émission', issued), field('Date d’échéance', due),
      ...sums.map(([, label, control]) => field(label + ' (' + currency + ')', control)), alert);
    modal({ title: 'Préparer la facture fournisseur', content: body, beforeClose: () => !writing,
      actions: [{ label: 'Créer le brouillon', kind: 'primary', icon: 'check', onClick: async close => {
        if (writing || scope() !== owner || ![title, issued, due, ...sums.map(([, , field]) => field)].every(field => field.reportValidity())) return;
        writing = true;
        try {
          const money = Object.fromEntries(sums.map(([key, , amount]) => [key, { amount: Number(amount.value), currency }]));
          const data = { ...money, state: 'draft', legalEntityID: row.legalEntityID, supplierID: row.supplierID,
            reference: row.reference, documentID: row.artifactFileID, issuedAt: utcDate(issued.value), dueAt: utcDate(due.value) };
          const saved = await saveSpecialized('supplier-bills', { id, title: title.value.trim(), status: 'draft', data });
          bills = [...bills, saved]; writing = false; close(); detail(row);
          toast('Brouillon enregistré. Vous pouvez maintenant le rapprocher.');
        } catch (error) { alert.replaceChildren(issue(error)); }
        finally { writing = false; }
      } }] });
  }

  function draw() {
    result.replaceChildren();
    if (!entity.value) { result.append(emptyState('Choisir une entité', 'Les factures sont classées par entité juridique.', 'invoice')); return; }
    const term = search.value.trim().toLocaleLowerCase('fr');
    const shown = rows.filter(row => (matchFilter.value === 'all' || (matchFilter.value === 'linked') === Boolean(row.billID))
      && (!term || [row.reference, suppliers.find(supplier => equals(supplier.id, row.supplierID))?.title]
        .some(value => String(value || '').toLocaleLowerCase('fr').includes(term))));
    result.append(dataTable({ rows: shown, name: 'incoming-electronic-invoices',
      empty: rows.length ? 'Aucune facture correspondante parmi les imports chargés' : 'Aucune facture importée',
      columns: [{ id: 'reference', label: 'Référence' }, { id: 'format', label: 'Format' },
        { id: 'supplierID', label: 'Fournisseur', value: row => suppliers.find(v => equals(v.id, row.supplierID))?.title || 'Fournisseur' },
        { id: 'status', label: 'Rapprochement', value: row => row.billID ? 'Facture reliée' : 'À rapprocher' }],
      onOpen: detail }));
    if (cursor) result.append(button('Charger la suite', { iconName: 'add', onClick: () => load(true) }));
  }

  search.addEventListener('input', draw);
  matchFilter.addEventListener('change', draw);
  entity.addEventListener('change', () => { importPending = stagedImport = null; search.value = ''; matchFilter.value = 'all'; drawForm(); void load(); });
  for (const control of [file, supplier]) control.addEventListener('change', () => { importPending = stagedImport = null; drawControls(); });
  add.addEventListener('click', async () => {
    const selectedFile = file.files?.[0];
    const entityID = entity.value, supplierID = supplier.value;
    if (reading || !selectedFile || !entityID || !supplierID) return;
    reading = true;
    entity.disabled = supplier.disabled = file.disabled = true;
    drawControls();
    feedback.textContent = 'Vérification et enregistrement…';
    try {
      if (!importPending) {
        if (!stagedImport) {
          const source = await invoiceAttachment(selectedFile);
          const info = await inspect(source.xml);
          if (source.isPDF && info.format !== 'CII') throw Error('La pièce embarquée Factur-X doit contenir une facture CII.');
          stagedImport = { source, info };
        }
        if (scope() !== owner || !hasAny('manageFinance')) return;
        const { source, info } = stagedImport;
        stagedImport.artifact ||= await uploadFile(new File([source.xml], source.xml.name, { type: xmlType }), 'workflowAttachment', state.user.id);
        if (scope() !== owner) return;
        if (source.original) stagedImport.original ||= await uploadFile(source.original, 'workflowAttachment', state.user.id);
        if (scope() !== owner) return;
        const { artifact, original } = stagedImport;
        importPending = { id: crypto.randomUUID(), entityID, supplierID, artifactFileID: artifact.id,
          format: info.format, reference: info.reference, confirmed: true, ...(original && { originalPDFFileID: original.id }) };
      }
      const { item } = await call(base + 'incoming', { method: 'POST', body: importPending, operationID: importPending.id });
      if (scope() !== owner) return;
      file.value = ''; importPending = stagedImport = null; feedback.textContent = 'Import enregistré.';
      await load();
      if (pane.isConnected) detail(item);
    } catch (error) { if (scope() === owner) feedback.replaceChildren(issue(error)); }
    finally { reading = false; entity.disabled = supplier.disabled = file.disabled = false; drawControls(); }
  });

  pane.append(h('p', { class: 'sq-inline-notice', text: 'Les pièces de ce registre sont importées manuellement.' }),
    canWrite ? button('Suivre le raccordement Squared', { iconName: 'globe', onClick: () => setRoute('finance', 'electronic-invoicing') }) : null,
    field('Entité juridique', entity), form,
    h('div', { class: 'form-row' }, field('Rechercher une facture', search), field('Rapprochement', matchFilter)),
    button('Actualiser les imports', { iconName: 'sync', onClick: () => load() }), result);
  drawForm();
  await load();
  return pane;
}

const fieldSet = (definition, initial = {}) => {
  const controls = definition.map(([key, label, options]) => {
    const control = Array.isArray(options) ? select(initial[key] || options[0].value, options)
      : input(initial[key] ?? '', { ...options });
    return { key, control, node: field(label, control) };
  });
  return { node: h('div', { class: 'form-row' }, ...controls.map(v => v.node)),
    read: () => {
      if (!controls.every(v => v.control.reportValidity())) throw Error('Complétez les informations obligatoires.');
      return Object.fromEntries(controls.map(v => [v.key, v.control.value.trim()]));
    } };
};
const addressFields = [['street', 'Adresse', { required: true, maxLength: 200 }], ['postalCode', 'Code postal', { required: true, pattern: '[0-9]{5}' }],
  ['city', 'Ville', { required: true, maxLength: 100 }]];
const partyFields = [['name', 'Raison sociale', { required: true, maxLength: 180 }], ['siren', 'SIREN', { required: true, maxLength: 24 }],
  ['vat', 'Numéro de TVA', { maxLength: 28 }], ['endpoint', 'Adresse électronique de facturation (0225)', { required: true, maxLength: 125 }], ...addressFields];

export async function openElectronicInvoice(row) {
  const path = '/v1/workflows/finance/invoices/' + encodeURIComponent(row.id) + '/electronic-invoice';
  try {
    const data = await call(path);
    const root = h('div', { class: 'stack' });
    let busy = false;
    function artifact(item) {
      root.replaceChildren(section('XML UBL enregistré',
        h('p', { text: 'Version source ' + item.sourceVersion + ' · ' + formatDate(item.createdAt) }),
        h('p', { class: 'squad-digest', text: 'SHA-256 ' + item.sha256 }),
        button('Télécharger le XML', { iconName: 'download', onClick: () => downloadBlob(new Blob([item.xml], { type: xmlType }), item.filename) })));
    }
    if (data.item) artifact(data.item);
    else if (!data.eligible || !hasAny('manageFinance')) root.append(emptyState('Export indisponible', 'Le serveur vérifie l’état, la devise et le périmètre de la facture.', 'invoice'));
    else {
      const vendor = fieldSet(partyFields, data.seller), customer = fieldSet(partyFields, data.buyer);
      const admin = fieldSet([
        ['supply', 'Nature de l’opération', [{ value: 'services', label: 'Services' }, { value: 'goods', label: 'Biens' }, { value: 'mixed', label: 'Mixte' }]],
        ['vatMode', 'Régime TVA', [{ value: 'standard', label: 'TVA facturée' }, { value: 'franchise', label: 'Franchise en base' }]],
        ['supplyDate', 'Date de livraison ou prestation', { type: 'date', required: true }],
        ['sellerSiret', 'SIRET vendeur', { maxLength: 24 }], ['sellerLegalForm', 'Forme juridique', { maxLength: 160 }],
        ['sellerRegistrationNote', 'Mention d’immatriculation', { maxLength: 160 }], ['orderReference', 'Référence de commande', { maxLength: 160 }],
        ['payment', 'Modalités de paiement', { required: true, maxLength: 500 }], ['latePenalty', 'Pénalités de retard', { required: true, maxLength: 500 }],
        ['discountTerms', 'Conditions d’escompte', { required: true, maxLength: 500 }]
      ], { sellerSiret: data.seller?.siret, supplyDate: data.issuedAt, payment: data.terms });
      const delivery = fieldSet(addressFields);
      const usesDelivery = h('input', { type: 'checkbox' }), vatOnDebit = h('input', { type: 'checkbox' });
      delivery.node.hidden = true;
      usesDelivery.addEventListener('change', () => { delivery.node.hidden = !usesDelivery.checked; });
      const alert = h('div', { role: 'status' });
      const generate = button('Générer le XML UBL', { kind: 'primary', iconName: 'check', onClick: async () => {
        if (busy) return;
        busy = true; generate.disabled = true;
        try {
          const body = { version: data.version, seller: vendor.read(), buyer: customer.read(), ...admin.read(),
            vatOnDebit: vatOnDebit.checked, delivery: usesDelivery.checked ? delivery.read() : null };
          const { item } = await call(path, { method: 'POST', body, operationID: crypto.randomUUID() });
          artifact(item);
        } catch (error) { alert.replaceChildren(issue(error)); }
        finally { busy = false; generate.disabled = false; }
      } });
      root.append(section('Vendeur', vendor.node), section('Acheteur', customer.node),
        section('Opération et conditions', admin.node, field('TVA sur les débits', vatOnDebit),
          field('Adresse de livraison distincte', usesDelivery), delivery.node), generate, alert);
    }
    return modal({ title: 'Facture électronique UBL', content: root, wide: true, beforeClose: () => !busy });
  } catch (error) { toast(errorMessage(error), 'error'); }
}

export function renderQualification() {
  const status = h('div', { role: 'status' }), check = button('Vérifier l’accès de qualification', { iconName: 'sync' });
  async function refresh(method = 'GET') {
    check.disabled = true;
    try {
      const data = await call(base + 'qualification', { method });
      const labels = { pending: 'En attente de l’accès PISTE à l’annuaire de qualification.',
        configured: 'Les paramètres de qualification sont enregistrés.',
        reachable: 'L’annuaire PPF de qualification répond.',
        authorizationRequired: 'PISTE ou l’annuaire a refusé l’accès.',
        unavailable: 'L’accès de qualification est momentanément indisponible.' };
      status.textContent = labels[data.state] || 'État indisponible.';
      check.hidden = data.state === 'pending';
    } catch (error) { status.replaceChildren(issue(error)); }
    finally { check.disabled = false; }
  }
  check.addEventListener('click', () => void refresh('POST'));
  void refresh();
  return h('div', { class: 'sq-pane stack' },
    pageHeader({ eyebrow: 'Finance', title: 'Raccordement Squared', subtitle: 'Préparez la réception et retrouvez l’état de qualification de la plateforme.' }),
    section('Recevoir et traiter une facture',
      h('p', { text: 'La réception dans Squad est manuelle. L’import XML conserve la pièce d’origine et permet le rapprochement fournisseur.' }),
      button('Ouvrir la boîte des factures reçues', { iconName: 'ArrowRight', kind: 'primary', onClick: () => setRoute('finance', 'incoming-electronic-invoices') }),
      h('a', { href: 'https://www.impots.gouv.fr/professionnel/questions/partir-de-quand-suis-je-concerne-par-la-reforme-de-la-facturation', target: '_blank', rel: 'noopener', text: 'Vérifier mon calendrier de facturation électronique' })),
    section('Qualification PPF', status, check),
    platformApplication());
}

export async function openTransmissionReceipt(id) {
  const owner = scope();
  const data = await call('/v1/workflows/finance/transmissions/' + encodeURIComponent(id));
  if (scope() !== owner) return;
  const item = data.item, details = item.content || {};
  const labels = { prepared: 'Préparée', sent: 'Remise déclarée', accepted: 'Acceptation déclarée',
    rejected: 'Rejet déclaré', cancelled: 'Annulée' };
  const download = (fileID, label) => fileID && button(label, { iconName: 'download', onClick: async () => {
    try { await call('/v1/files/' + encodeURIComponent(fileID) + '/content', { download: true }); }
    catch (error) { toast(errorMessage(error), 'error'); }
  } });
  return scopedModal({ title: item.title, wide: true, content: h('div', { class: 'stack' },
    h('p', { class: 'sq-inline-notice', text: 'Registre des remises et retours déclarés.' }),
    h('p', { text: labels[item.state] || item.state }),
    details.recipient && h('p', { text: 'Destinataire · ' + details.recipient }),
    details.artifactSHA256 && h('code', { class: 'squad-digest', text: details.artifactSHA256 }),
    download(details.artifactFileID, 'Télécharger la pièce préparée'),
    section('Historique', ...(data.history || []).map(event => h('article', { class: 'stack' },
      h('strong', { text: [labels[event.state] || event.state, event.external_reference].filter(Boolean).join(' · ') }),
      event.created_at && h('time', { datetime: event.created_at, text: formatDate(event.created_at, true) }),
      event.note && h('p', { text: event.note }),
      download(event.evidence_file_id, 'Télécharger le justificatif'),
      event.evidence_sha256 && h('p', {}, 'Empreinte du justificatif ', h('code', { class: 'squad-digest', text: event.evidence_sha256 }))))),
    data.historyLimited && h('p', { text: 'Historique limité aux 500 premières déclarations.' })) });
}
