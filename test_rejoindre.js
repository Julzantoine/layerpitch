// Fenêtre « Rejoindre le projet » (lot 6, 17/12) : un état = un écran, la connexion seulement au clic, et les règles
// côté serveur (lien haché, connexion directe réservée à une adresse vierge, fonctions en écriture interdites au navigateur).
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
let failures = 0;
const check = (l, c) => { console.log((c ? 'OK  ' : 'FAIL') + ' - ' + l); if (!c) failures++; };
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const html = read('rejoindre.html');
const script = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
const wait = () => new Promise(r => setTimeout(r, 30));

async function open(reply, { hash = '#i=' + 'a'.repeat(43), role = null } = {}) {
  const dom = new JSDOM('<body><div id="content"></div></body>', { runScripts: 'outside-only', url: 'https://beta.layerpitch.com/rejoindre.html?lang=fr' + hash });
  const w = dom.window, calls = [];
  w.eval(read('layerpitch-i18n.js'));
  w.LayerPitchAuth = {
    getMyProfile: async () => ({ profile: { onboardingCompleted: false } }),
    ensureMyStudioProfile: async () => { calls.push('studioProfile'); return {}; },
    ensureMyComposerProfile: async () => { calls.push('composerProfile'); return {}; },
    markOnboardingComplete: async () => ({ ok: true }),
  };
  w.LayerPitchSupabaseClient = { getClient: () => ({
    functions: { invoke: async (n, { body }) => { calls.push(body.action); return { data: body.action === 'join' ? { session: { access_token: 'a', refresh_token: 'r' } } : reply }; } },
    auth: { setSession: async () => { calls.push('setSession'); return {}; }, signOut: async () => ({}), getSession: async () => ({ data: { session: null } }) },
    rpc: async n => { calls.push(n); return { data: n === 'respond_project_invitation' ? 'projet-1' : {} }; },
  }) };
  w.eval(script);
  await wait();
  return { w, calls, text: () => w.document.getElementById('content').textContent };
}

(async () => {
  const base = { inviterName: 'Jules', projectTitle: 'Kou de Maître <b>', memberId: 'm1' };
  let p = await open({ ...base, state: 'new', name: 'Alexandre' });
  check('nouvelle personne : « X t’invite sur Y », nom prérempli', /Jules t'invite sur Kou de Maître <b>/.test(p.text()) && p.w.document.getElementById('name').value === 'Alexandre');
  check('ouvrir la page ne connecte personne', p.calls.join() === 'open');
  p.w.document.getElementById('name').value = 'a@b.fr';
  p.w.document.getElementById('form').dispatchEvent(new p.w.Event('submit', { cancelable: true }));
  await wait();
  check('une adresse e-mail est refusée comme nom, sans connexion', p.calls.join() === 'open');
  p.w.document.getElementById('name').value = 'Alex';
  p.w.document.querySelector('[data-role="studio"]').click();
  p.w.document.getElementById('form').dispatchEvent(new p.w.Event('submit', { cancelable: true }));
  await wait();
  check('« Rejoindre » : connexion, nom, invitation acceptée, puis compte préparé', p.calls.join() === 'open,join,setSession,set_my_identity,respond_project_invitation,studioProfile,seed_my_demo_project');

  p = await open({ ...base, state: 'known', maskedEmail: 'a•••@studio.fr' });
  check('compte existant : lien envoyé à son adresse, pas de bouton « Rejoindre »', /a•••@studio\.fr/.test(p.text()) && !p.w.document.getElementById('name'));
  p = await open({ ...base, state: 'other', maskedEmail: 'a•••@studio.fr', currentEmail: 'x@y.fr' });
  check('autre compte connecté : on le dit, on propose de se déconnecter', /x@y\.fr/.test(p.text()) && /Me déconnecter/.test(p.text()));
  p = await open({ state: 'dead' });
  check('lien mort : message clair', /ne fonctionne plus/.test(p.text()));
  p = await open({}, { hash: '' });
  check('sans lien : message clair, aucun appel', /ne fonctionne plus/.test(p.text()) && !p.calls.length);

  const sql = read('supabase/migrations/20261218010000_invite_links.sql');
  check('lecture du lien interdite au navigateur', /revoke execute on function public\.invite_link_lookup\(text\) from public, anon, authenticated/.test(sql));
  check('connexion directe : jamais connecté ET rien d’autre en attente', /last_sign_in_at is null/.test(sql) && ['project_members o', 'studio_members', 'album_contributors', 'album_rights_holders'].every(t => sql.includes('from public.' + t)));
  check('feu vert fermé à la création', /'invite_window'/.test(sql) && !/released\s*=\s*true/.test(sql));
  const fn = read('supabase/functions/project-invite-link/index.ts');
  check('« join » refusé si déjà connecté ou compte non vierge', /if \(caller \|\| !inv\.direct\) return/.test(fn));
  check('le lien de connexion demandé part à l’adresse invitée', /to: inv\.email/.test(fn));
  const notify = read('supabase/functions/project-notify/index.ts');
  check('seule l’empreinte du lien est gardée, pendant 14 jours', /invite_token_hash: hash/.test(notify) && /14 \* 864e5/.test(notify) && /rejoindre\.html#i=/.test(notify));

  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
