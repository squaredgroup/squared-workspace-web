import { actions, button, card, errorBox, field, h, hasAny, input, PrivatePreferences, scope, select, stack } from './operation-kit.js';

const milestones = [
    ['identity', 'Identité et mandat', 'Entité candidate, SIREN et représentation légale.'],
    ['iso27001', 'Certification ISO/IEC 27001', 'Attestation valide sur le système de la plateforme.'],
    ['hosting', 'Hébergement et localisation', 'Exploitation dans l’UE, garanties de transfert et qualification de l’hébergeur le cas échéant.'],
    ['procedure', 'Dossier technique', 'Authentification, annuaire, réception, émission, données de transaction, paiements et incidents.'],
    ['filing', 'Dépôt auprès de la DGFiP', 'Référence de candidature et retour du service d’immatriculation.'],
    ['ppf', 'Qualification du portail public', 'Accès de qualification et preuves des échanges exigés.'],
    ['interop', 'Interopérabilité avec une plateforme', 'Compte rendu des cas d’émission, de réception, de rejet et de reprise.'],
    ['registration', 'Décision d’immatriculation', 'Référence et date d’effet de la décision officielle.']
];
const statuses = [
    { value: 'pending', label: 'À préparer' },
    { value: 'inProgress', label: 'En cours' },
    { value: 'documented', label: 'Pièce ou résultat référencé' }
];

export function platformApplication() {
    if (!hasAny('manageFinance')) return null;
    const owner = scope(), preferences = new PrivatePreferences('finance.platform-application.v1');
    const feedback = h('div', { role: 'status' }), rows = stack(), controls = [];
    let loaded = false, busy = false;
    const allowed = () => scope() === owner && hasAny('manageFinance');
    const save = button('Enregistrer le dossier', { iconName: 'check', kind: 'primary', onClick: persist });
    const reload = button('Relire le suivi', { iconName: 'sync', onClick: load });
    function update() {
        save.disabled = busy || !loaded;
        reload.disabled = busy;
        for (const { status, reference } of controls) status.disabled = reference.disabled = busy;
    }
    async function load() {
        if (busy || !allowed()) return;
        busy = true;
        feedback.textContent = 'Lecture du dossier…';
        update();
        try {
            const value = await preferences.load({ items: {} });
            if (!allowed()) return;
            controls.splice(0, controls.length, ...milestones.map(([id]) => ({
                id, status: select(value.items?.[id]?.state || 'pending', statuses),
                reference: input(value.items?.[id]?.reference || '', { maxLength: 160, placeholder: 'Référence et date' })
            })));
            const sections = milestones.map(([, title, detail], index) => {
                const { status, reference } = controls[index];
                return card(title, detail, h('div', { class: 'form-row' }, field('État', status), field('Référence', reference)));
            });
            rows.replaceChildren(...sections);
            loaded = true;
            feedback.textContent = '';
        } catch (error) {
            if (allowed()) feedback.replaceChildren(errorBox(error));
        } finally { busy = false; update(); }
    }
    async function persist() {
        if (!loaded || busy || !allowed()) return;
        const entries = controls.map(({ id, status, reference }) => [id, { state: status.value, reference: reference.value.trim() }]);
        if (entries.some(([, entry]) => new TextEncoder().encode(entry.reference).length > 160 || (entry.state === 'documented' && !entry.reference))) {
            feedback.textContent = 'Ajoutez une référence à chaque étape documentée, dans la limite de 160 octets.';
            return;
        }
        busy = true;
        feedback.textContent = '';
        update();
        try {
            await preferences.save({ items: Object.fromEntries(entries) });
            if (allowed()) feedback.textContent = 'Suivi de candidature enregistré.';
        } catch (error) { if (allowed()) feedback.replaceChildren(errorBox(error)); }
        finally { busy = false; update(); }
    }
    void load();
    return card('Dossier de candidature Squared', 'Suivi personnel synchronisé. Conservez des références de pièces et d’étapes.',
        stack(feedback, rows, actions(save, reload),
            h('a', { href: 'https://www.impots.gouv.fr/facturation-electronique-et-plateformes-agreees', target: '_blank',
                rel: 'noopener', text: 'Ouvrir la démarche et ses pièces officielles' })));
}
