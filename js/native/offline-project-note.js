import { actions, blankDoc, block, button, card, errorBox, field, h, hasAny, lifecycle, listStudio, notice, saveDoc, scopeSignal, stack, state, textarea } from './operation-kit.js';
import { LocalVault } from './offline-vault.js';

const noteScope = 'project-offline-note:v1';
const duration = 30 * 86400000;
async function noteID(projectID) {
    const user = state.user;
    const organization = user.organizationID || user.organizationId || user.organization_id;
    const seed = [organization, user.id, projectID].map(value => value.toUpperCase()).join(':') + ':' + noteScope;
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed))).slice(0, 16);
    bytes[6] = (bytes[6] & 15) | 80;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function offlineProjectNote(projectID) {
    const session = scopeSignal(), vault = new LocalVault(), vaultKey = 'offline-project-note-v1-' + projectID;
    const body = stack(), feedback = h('div', { role: 'status' });
    const text = textarea('', { rows: 5, maxLength: 4000, placeholder: 'Écrivez votre note de projet…' });
    const prepareButton = button('Préparer cette note', { iconName: 'download', onClick: prepare });
    const keep = button('Enregistrer sur cet appareil', { iconName: 'document', onClick: () => run(saveLocal) });
    const sync = button('Synchroniser la note', { iconName: 'sync', kind: 'primary', onClick: synchronize });
    const root = card('Note de projet hors ligne', 'Préparez une note personnelle, puis synchronisez les modifications quand la connexion revient.', stack(feedback, body));
    let draft, conflicting, busy = false;
    const allowed = () => session.valid() && hasAny('manageDocuments');
    const fresh = () => draft && draft.expiresAt > Date.now();
    const currentText = () => text.value.trim();
    lifecycle(root, session.stop);

    async function readServer(id) {
        const pages = await listStudio('page', { projectID });
        if (!allowed()) throw Error('Le compte actif ou ses droits ont changé.');
        const item = pages.find(row => row.id.toLowerCase() === id);
        if (item && (item.shared || item.content.viewScope !== noteScope || item.ownerID !== state.user.id))
            throw Error('Cette note ne fait plus partie de votre périmètre.');
        return item;
    }
    function draw() {
        if (!allowed()) return;
        if (!fresh()) {
            body.replaceChildren(prepareButton);
            prepareButton.disabled = busy;
            return;
        }
        text.disabled = busy;
        keep.disabled = busy || currentText() === draft.localText;
        sync.disabled = busy || !!conflicting;
        body.replaceChildren(
            h('p', { text: 'Version serveur ' + draft.document.version + ' · Copie disponible jusqu’au ' +
                new Intl.DateTimeFormat('fr-FR').format(draft.expiresAt) }),
            field('Texte de la note', text), actions(keep, sync),
            conflicting && card('La note serveur a changé', 'Votre texte est conservé sur cet appareil.',
                stack(h('p', { text: 'Version serveur ' + conflicting.version }), h('pre', { text: conflicting.content.blocks[0]?.text || '' }),
                    button('Garder mon texte sur cette nouvelle base', { disabled: busy, iconName: 'updateRight', onClick: () => run(async () => {
                        await persist(conflicting, draft.expiresAt);
                        conflicting = null;
                        feedback.textContent = 'Votre texte est conservé. Synchronisez pour l’enregistrer sur le serveur.';
                    }) }))));
    }
    async function run(operation) {
        if (busy || !allowed()) return;
        busy = true;
        feedback.textContent = '';
        draw();
        try { await operation(); }
        catch (error) { if (allowed()) feedback.replaceChildren(errorBox(error)); }
        finally { busy = false; draw(); }
    }
    async function persist(document, expiresAt) {
        if (!allowed()) return;
        if (currentText().length > 4000 || expiresAt <= Date.now()) throw Error('La note est trop longue ou sa copie a expiré.');
        const next = { document, localText: currentText(), expiresAt };
        await vault.put(vaultKey, next, (expiresAt - Date.now()) / 86400000);
        if (allowed()) draft = next;
    }
    async function saveLocal() {
        if (!fresh()) throw Error('La copie a expiré.');
        await persist(draft.document, draft.expiresAt);
        if (allowed()) feedback.textContent = 'Modifications enregistrées sur cet appareil.';
    }
    async function prepare() {
        return run(async () => {
            const id = await noteID(projectID);
            const current = await readServer(id);
            let document = current;
            if (!document) {
                document = { ...blankDoc('page', 'Note personnelle du projet', projectID), id, shared: false };
                document.content.viewScope = noteScope;
                document.content.blocks = [{ ...block(), id }];
            }
            text.value = document.content.blocks[0]?.text || '';
            await persist(document, Date.now() + duration);
            feedback.textContent = 'Note préparée sur cet appareil.';
        });
    }
    async function synchronize() {
        return run(async () => {
            if (!fresh()) throw Error('La copie a expiré.');
            await persist(draft.document, draft.expiresAt);
            const id = draft.document.id.toLowerCase(), remote = await readServer(id);
            if (remote && (remote.content.blocks[0]?.text || '') === currentText()) {
                await finish(remote);
                return;
            }
            if (remote && remote.version !== draft.document.version) {
                conflicting = remote;
                return;
            }
            if (!remote && draft.document.version) throw Error('La note serveur est indisponible. Le brouillon local est conservé.');
            const next = structuredClone(remote || draft.document);
            if (!next.content.blocks.length) next.content.blocks.push({ ...block(), id });
            next.content.blocks[0].text = currentText();
            await finish(await saveDoc(next));
        });
    }
    async function finish(remote) {
        if (!allowed()) return;
        await persist(remote, Date.now() + duration);
        feedback.textContent = 'Note synchronisée · version ' + remote.version + '.';
    }
    text.addEventListener('input', () => { keep.disabled = busy || currentText() === draft?.localText; });
    void run(async () => {
        draft = await vault.get(vaultKey);
        if (fresh()) text.value = draft.localText;
    });
    return root;
}
