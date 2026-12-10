import { button, card, errorBox, field, h, hasAny, modal, notice, scope, stack } from './operation-kit.js';

const codes = new Set(['S10.G00.00.005', 'S10.G00.00.006', 'S20.G00.05.005', 'S90.G00.90.001', 'S90.G00.90.002']);
async function inspect(file, period) {
    if (!file || file.size < 1 || file.size > 5 * 1024 * 1024) throw Error('Choisissez un fichier de 5 Mo maximum.');
    const data = await file.arrayBuffer();
    if (new Uint8Array(data).includes(0)) throw Error('Le fichier ne peut pas être lu comme un texte DSN Latin-1.');
    const lines = new TextDecoder('iso-8859-1').decode(data).replaceAll('\r\n', '\n').split('\n');
    if (lines.at(-1) === '') lines.pop();
    const values = new Map(), checks = [];
    let invalid = 0, declarations = 0;
    for (const line of lines) {
        const match = /^(S[0-9]{2}\.G[0-9]{2}\.[0-9]{2}\.[0-9]{3}),'([^\p{Cc}]*)'$/u.exec(line);
        if (!match) { invalid++; continue; }
        const [, code, value] = match;
        if (code === 'S20.G00.05.001') declarations++;
        if (codes.has(code)) {
            if (!values.has(code)) values.set(code, []);
            values.get(code).push(value);
        }
    }
    function unique(code, pattern) {
        const entries = values.get(code) || [];
        return entries.length === 1 && pattern.test(entries[0]) ? entries[0] : null;
    }
    if (!lines[0]?.startsWith('S10.G00.00.')) checks.push('Entête S10 absent au début du fichier.');
    const version = unique('S10.G00.00.006', /^P[0-9]{2}V[0-9]{2}$/);
    const deposit = unique('S10.G00.00.005', /^(01|02)$/);
    if (!version) checks.push('Rubrique de version S10.G00.00.006 absente, répétée ou invalide.');
    if (!deposit) checks.push('Code d’envoi S10.G00.00.005 absent, répété ou invalide.');
    if (Number(unique('S90.G00.90.001', /^\d{1,12}$/)) !== lines.length) checks.push('Le compteur S90.G00.90.001 ne correspond pas au nombre de rubriques.');
    if (!declarations || Number(unique('S90.G00.90.002', /^\d{1,5}$/)) !== declarations) checks.push('Le compteur S90.G00.90.002 ne correspond pas au nombre de déclarations.');
    if (!lines.at(-2)?.startsWith('S90.G00.90.001,') || !lines.at(-1)?.startsWith('S90.G00.90.002,'))
        checks.push('Les deux totaux S90 sont attendus à la fin de l’envoi.');
    const [year, month] = period.split('-');
    if ((values.get('S20.G00.05.005') || []).some(value => value !== '01' + month + year))
        checks.push('Au moins un mois déclaré diffère du mois sélectionné.');
    const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    return { version, deposit, invalid, checks, rows: lines.length, declarations, sha256: [...sha].map(byte => byte.toString(16).padStart(2, '0')).join('') };
}

export function openDSNReview(period) {
    if (!hasAny('manageHR') || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return;
    const owner = scope(), file = h('input', { type: 'file', accept: '.dsn,.txt,text/plain' });
    const output = stack(), feedback = h('div', { role: 'status' });
    let busy = false;
    const valid = () => scope() === owner && hasAny('manageHR');
    const read = button('Lire le fichier DSN', { kind: 'primary', iconName: 'search', onClick: run });
    async function run() {
        if (busy || !valid()) return;
        busy = file.disabled = read.disabled = true;
        output.replaceChildren();
        feedback.textContent = 'Lecture locale…';
        try {
            const result = await inspect(file.files[0], period);
            if (!valid()) return;
            feedback.textContent = '';
            output.replaceChildren(card('Résultat du précontrôle', '', stack(
                h('p', { text: 'Norme lue · ' + (result.version || 'Absente ou invalide') }),
                h('p', { text: 'Nature de l’envoi · ' + ({ '01': 'Essai', '02': 'Réel' }[result.deposit] || 'Non reconnue') }),
                h('p', { text: result.rows + ' rubriques · ' + result.declarations + ' déclarations' }),
                result.invalid > 0 && notice(result.invalid + ' ligne(s) hors format détectée(s).', 'error'),
                ...result.checks.map(message => notice(message, 'error')),
                !result.invalid && !result.checks.length && notice('Structure cohérente sur les contrôles effectués.'),
                h('code', { class: 'squad-digest', text: 'SHA-256 ' + result.sha256 }))));
        } catch (error) { if (valid()) feedback.replaceChildren(errorBox(error)); }
        finally { busy = file.disabled = read.disabled = false; }
    }
    return modal({ title: 'Précontrôle d’un fichier DSN', subtitle: period + ' · Lecture sur cet appareil', wide: true,
        content: stack(notice('Vérifiez la structure et les compteurs d’un fichier existant. Les contrôles métier et le dépôt dépendent du circuit Net-entreprises.'),
            field('Fichier DSN', file), read, feedback, output,
            h('a', { href: 'https://www.net-entreprises.fr/declaration/outils-de-controle-dsn-val/', target: '_blank', rel: 'noopener',
                text: 'Contrôles officiels DSN-Val et brique de contrôle' })) });
}
