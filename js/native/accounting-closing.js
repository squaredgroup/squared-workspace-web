import { listSpecialized } from '../api.js';
import { formatDate } from '../ui.js';
import { downloadBlob } from './components.js';
import { actions, button, call, card, emptyState, errorBox, field, h, hasAny, lifecycle, notice, scopeSignal, select, setRoute, stack } from './operation-kit.js';

const accounting = '/v1/workflows/accounting';
const postingControls = [
    ['missingEvidence', 'Justificatifs manquants'],
    ['unpostedInvoices', 'Factures clients'],
    ['unpostedSupplierBills', 'Factures fournisseurs'],
    ['unpostedPayments', 'Règlements'],
    ['unpostedSupplierCredits', 'Avoirs fournisseurs'],
    ['unpostedClientCredits', 'Avoirs clients']
];
const workbenchControls = [
    ['drafts', 'Brouillons d’écriture'],
    ['flows', 'Flux entre entités', 'flux-inter-poles'],
    ['unmatchedBankLines', 'Écritures de trésorerie à rapprocher', 'tresorerie'],
    ['unmatchedBankRows', 'Mouvements bancaires à rapprocher', 'tresorerie'],
    ['unallocatedAccounts', 'Comptes de résultat à solder']
];
const stateLabel = value => ({ open: 'Ouverte', closed: 'Clôturée' })[value] || 'État indisponible';

function closingItems(data) {
    const queue = postingControls.flatMap(([key, category]) => (data[key] || []).map(id => ({
        category, id, label: category, detail: key === 'missingEvidence' ? 'Pièce à joindre' : 'Écriture à préparer'
    })));
    const issues = new Set((data.sourceIssues || []).map(item => item.id));
    for (const item of data.sourceIssues || []) {
        queue.push({ category: 'Anomalies des sources', id: item.id, label: item.title, detail: item.reason });
    }
    for (const item of data.undatedSources || []) {
        if (!issues.has(item.id)) queue.push({ category: 'Anomalies des sources', id: item.id, label: 'Facture sans date', detail: 'Vérifiez la date de la pièce' });
    }
    for (const [key, category, destination] of workbenchControls) {
        for (const item of data.groupControls?.[key] || []) {
            queue.push({ category, id: item.id, label: item.title || item.reference || item.code || category,
                detail: item.currency ? 'Devise ' + item.currency : 'Contrôle de la période', destination });
        }
    }
    return queue;
}

function downloadControls(data, items, complete, readAt) {
    const meta = [readAt.toISOString(), data.digest, complete ? 'Complète' : 'Partielle'];
    const headers = ['Lecture UTC', 'Empreinte du contrôle', 'Couverture', 'Catégorie', 'Identifiant', 'Référence', 'Détail'];
    const rows = items.length ? items.map(item => [...meta, item.category, item.id, item.label, item.detail])
        : [[...meta, '', '', '', 'Aucun élément détaillé']];
    const cell = value => {
        const text = String(value ?? '');
        const safe = /^[=+\-@]/.test(text.trimStart()) ? "'" + text : text;
        return '"' + safe.replaceAll('"', '""') + '"';
    };
    const csv = [headers, ...rows].map(row => row.map(cell).join(';')).join('\r\n');
    downloadBlob(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }), 'controles-cloture.csv');
}

export async function renderClosingControls() {
    if (!hasAny('viewFinance', 'manageFinance')) return null;
    const session = scopeSignal();
    const entities = await listSpecialized('legal-entities', { signal: session.signal });
    if (!session.valid()) return null;

    const entity = select('', [{ value: '', label: 'Choisir une entité' },
        ...entities.map(item => ({ value: item.id, label: item.title }))]);
    const period = select('', [{ value: '', label: 'Choisir une période' }]);
    const feedback = h('div', { role: 'status' });
    const output = h('div', { class: 'stack' });
    const check = button('Calculer les contrôles', { iconName: 'sync', kind: 'primary', onClick: readClosing });
    period.disabled = check.disabled = true;

    async function readPeriods() {
        const id = entity.value;
        output.replaceChildren();
        period.replaceChildren(h('option', { value: '', text: 'Choisir une période' }));
        period.disabled = check.disabled = true;
        feedback.textContent = '';
        if (!id) return;
        entity.disabled = true;
        feedback.textContent = 'Chargement des périodes…';
        try {
            const periods = [], cursors = new Set();
            let cursor;
            do {
                const query = new URLSearchParams({ legalEntityID: id });
                if (cursor) query.set('periodCursor', cursor);
                const data = await call(accounting + '/catalog?' + query, { signal: session.signal });
                if (!session.valid()) return;
                periods.push(...(data.periods || []));
                cursor = data.nextPeriodCursor;
                if (cursor && cursors.has(cursor)) throw Error('La liste des périodes est incomplète. Relancez son chargement.');
                if (cursor) cursors.add(cursor);
            } while (cursor);
            periods.sort((a, b) => String(b.endsOn).localeCompare(String(a.endsOn)));
            period.append(...periods.map(item => h('option', { value: item.id,
                text: item.startsOn + ' → ' + item.endsOn + ' · ' + stateLabel(item.state) })));
            feedback.textContent = periods.length ? '' : 'Aucune période disponible pour cette entité.';
            period.disabled = !periods.length;
        } catch (error) {
            if (session.valid()) feedback.replaceChildren(errorBox(error), button('Réessayer', { onClick: readPeriods }));
        } finally { entity.disabled = false; }
    }

    async function readClosing() {
        const id = period.value;
        if (!id || !session.valid()) return;
        entity.disabled = period.disabled = check.disabled = true;
        output.replaceChildren();
        feedback.textContent = 'Lecture des contrôles de la période…';
        try {
            const data = await call(accounting + '/periods/' + encodeURIComponent(id) + '/closing', { signal: session.signal });
            if (!session.valid()) return;
            feedback.textContent = '';
            output.replaceChildren(closingResult(data));
        } catch (error) { if (session.valid()) feedback.replaceChildren(errorBox(error)); }
        finally { entity.disabled = period.disabled = check.disabled = false; }
    }

    function closingResult(data) {
        const items = closingItems(data), readAt = new Date();
        const complete = data.sourceCoverageComplete === true && !data.sourceIssuesLimited && data.groupControls?.limited === false;
        const filters = select('', [{ value: '', label: 'Toutes les catégories' },
            ...[...new Set(items.map(item => item.category))].sort().map(value => ({ value, label: value }))]);
        const list = h('div', { class: 'stack' });
        let shown = 20;
        function draw() {
            const visible = items.filter(item => !filters.value || item.category === filters.value);
            list.replaceChildren(...visible.slice(0, shown).map(item => h('article', { class: 'sq-inline-notice stack' },
                h('strong', { text: item.label }), h('span', { text: item.category + ' · ' + item.detail }),
                h('code', { text: item.id }), item.destination && button('Ouvrir le module', { iconName: 'arrowRight',
                    onClick: () => setRoute('finance', item.destination) }))));
            if (!visible.length) list.append(emptyState('Aucun élément détaillé', 'Consultez la couverture du contrôle pour cette période.'));
            if (visible.length > shown) list.append(button('Afficher les éléments suivants', { onClick: () => { shown += 20; draw(); } }));
        }
        filters.addEventListener('change', () => { shown = 20; draw(); });
        draw();
        return stack(
            h('p', { text: stateLabel(data.state) + ' · ' + (data.entries ?? '—') + ' écritures · Contrôle lu le ' + formatDate(readAt) }),
            !complete && notice('La couverture ou le détail des sources est partiel pour cette période.', 'error'),
            data.scope && h('p', { text: data.scope }),
            data.digest && h('code', { class: 'squad-digest', text: data.digest }),
            actions(button('Exporter les contrôles de clôture', { iconName: 'download', onClick: () => {
                if (session.valid()) downloadControls(data, items, complete, readAt);
            } })),
            field('Catégorie', filters), list
        );
    }

    entity.addEventListener('change', readPeriods);
    period.addEventListener('change', () => {
        check.disabled = !period.value;
        feedback.textContent = '';
        output.replaceChildren();
    });
    const root = card('Contrôles de clôture', 'Retrouvez les écarts et les pièces à régulariser selon la période.',
        stack(h('div', { class: 'form-row' }, field('Entité', entity), field('Période', period)),
            actions(check), feedback, output));
    lifecycle(root, session.stop);
    return root;
}
