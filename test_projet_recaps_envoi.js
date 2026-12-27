// Lot R2 (relecture du 18/12) : récapitulatifs par e-mail. Migration 20261218160000 (base jetable PGlite) + _shared/resend.ts,
// _shared/unsubscribe.ts, _shared/email.ts (chargés tels quels, types retirés par Node) + contrôles sur project-notify.
//  - note supprimée : plus de cloche, plus d'e-mail ; réponses supprimées avec leur note ; lignes déjà orphelines nettoyées
//  - désinscription : un réglage par personne, respecté avant chaque envoi, réactivation sans arriéré, lien signé infalsifiable
//  - envoi fiable : un destinataire à la fois, reprise après interruption, nouvel essai après 429, pas de doublon (clé d'idempotence)
//  - mineurs : libellés audio/montage, réponse de l'auteur sur sa note, nom provisoire dans la langue du lecteur, contraste du bouton
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.stack || e)); process.exit(1); });
  const fs = require('fs'), path = require('path');
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');

  // ---------- Modules partagés ----------
  const resend = await import('./supabase/functions/_shared/resend.ts');
  const unsub = await import('./supabase/functions/_shared/unsubscribe.ts');
  const email = await import('./supabase/functions/_shared/email.ts');

  const mkFetch = statuses => { const calls = []; const f = async (url, init) => { calls.push({ url, init }); const st = statuses.shift(); if (st === 'net') throw new Error('réseau'); return { ok: st >= 200 && st < 300, status: st, headers: { get: n => (typeof st === 'object' ? null : (n === 'retry-after' && f.retryAfter ? String(f.retryAfter) : null)) } }; }; f.calls = calls; return f; };
  const waits = []; const sleepFn = async ms => { waits.push(ms); };
  let f = mkFetch([200]);
  let r = await resend.resendSend({ to: 'a@x.test' }, 'cle-1', { apiKey: 'k', fetchFn: f, sleepFn });
  check('envoi réussi du premier coup', r.ok && r.attempts === 1 && f.calls.length === 1);
  check('la clé d\'idempotence part en en-tête', f.calls[0].init.headers['Idempotency-Key'] === 'cle-1');
  waits.length = 0; f = mkFetch([429, 429, 200]); f.retryAfter = 2;
  r = await resend.resendSend({}, 'cle-2', { apiKey: 'k', fetchFn: f, sleepFn });
  check('limite de débit (429) : on attend (Retry-After) et on réessaie jusqu\'au succès', r.ok && r.attempts === 3 && waits.join() === '2000,2000');
  check('chaque essai porte la MÊME clé (pas de doublon)', f.calls.every(c => c.init.headers['Idempotency-Key'] === 'cle-2'));
  waits.length = 0; f = mkFetch([429, 500, 'net', 200]);
  r = await resend.resendSend({}, null, { apiKey: 'k', fetchFn: f, sleepFn });
  check('panne passagère (429, 500, réseau coupé) : attente croissante puis succès', r.ok && r.attempts === 4 && waits.join() === '1000,2000,4000');
  f = mkFetch([422]); r = await resend.resendSend({}, 'k', { apiKey: 'k', fetchFn: f, sleepFn });
  check('refus définitif (422) : pas de nouvel essai, non passager', !r.ok && r.attempts === 1 && r.transient === false);
  f = mkFetch([429, 429, 429, 429]); r = await resend.resendSend({}, 'k', { apiKey: 'k', fetchFn: f, sleepFn });
  check('limite jamais levée : échec passager (les éléments sont rendus au passage suivant)', !r.ok && r.transient === true && r.attempts === 4);
  const k1 = await resend.idempotencyKey(['notes', 'p', 'q', 1, 2]), k2 = await resend.idempotencyKey(['notes', 'p', 'q', 1, 2]), k3 = await resend.idempotencyKey(['notes', 'p', 'q', 1, 2, 3]);
  check('clé d\'idempotence : stable pour les mêmes éléments, différente sinon, courte', k1 === k2 && k1 !== k3 && k1.length < 100);

  const P = '00000000-0000-0000-0000-000000000007', SECRET = 'secret-de-test-assez-long-0123456789';
  const tok = await unsub.unsubscribeToken(P, SECRET);
  check('lien de désinscription : relu avec le bon secret', (await unsub.readUnsubscribeToken(tok, SECRET)) === P);
  check('lien de désinscription : refusé avec un autre secret', (await unsub.readUnsubscribeToken(tok, SECRET + 'x')) === null);
  const other = '00000000-0000-0000-0000-000000000008';
  check('lien de désinscription : impossible de viser un autre compte avec la signature d\'un autre', (await unsub.readUnsubscribeToken(other + '.' + tok.split('.')[1], SECRET)) === null);
  check('lien de désinscription : formes invalides refusées', (await Promise.all([undefined, '', 'abc', tok + '.x', P + '.zz'].map(t => unsub.readUnsubscribeToken(t, SECRET)))).every(x => x === null));
  const links = unsub.unsubscribeLinks(tok);
  check('lien : page avec le jeton après « # », fonction pour le POST en un clic', links.page.includes('desabonnement.html#t=') && links.post.includes('/functions/v1/recap-unsubscribe?t='));

  // ---------- E-mails : en-têtes, pied de page, libellés, contraste ----------
  const h = email.unsubHeaders(links);
  check('en-têtes List-Unsubscribe et List-Unsubscribe-Post (un clic)', h['List-Unsubscribe'].includes(links.post) && h['List-Unsubscribe'].includes(links.page) && h['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click');
  const m = email.brandedMail({ title: { fr: 'T', en: 'T' }, body: [{ fr: 'x', en: 'x' }], button: { fr: 'Ouvrir', en: 'Ouvrir' }, link: 'https://beta.layerpitch.com/p', unsubscribe: { url: links.page, headers: h } });
  check('gabarit : lien « ne plus recevoir » dans le pied (page et texte) + en-têtes', m.html.includes(links.page) && m.text.includes(links.page) && m.headers && m.headers['List-Unsubscribe-Post']);
  const m0 = email.brandedMail({ title: { fr: 'T', en: 'T' }, body: [], button: { fr: 'Ouvrir', en: 'Ouvrir' }, link: 'https://beta.layerpitch.com/p' });
  check('gabarit : sans désinscription (invitation), aucun lien ni en-tête', !m0.html.includes('desabonnement') && !m0.headers);
  const lum = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  check('contraste du bouton principal ≥ 4,5:1 (' + ratio(email.BUTTON_BG, '#ffffff').toFixed(2) + ')', ratio(email.BUTTON_BG, '#ffffff') >= 4.5 && m.html.includes(`background:${email.BUTTON_BG}`));
  check('contraste du pied de page ≥ 4,5:1 sur le fond du gabarit', ratio(email.MUTED, '#eef1f5') >= 4.5);
  const notify = read('supabase/functions/project-notify/index.ts');
  check('plus aucun bouton #2f80c0 (texte blanc) dans project-notify ni le gabarit', !/background:#2f80c0/.test(notify) && !/background:#2f80c0/.test(read('supabase/functions/_shared/email.ts')));
  check('nom provisoire en français pour un lecteur français, en anglais pour un lecteur anglais', email.localName('Membre · 4821', false) === 'Membre · 4821' && email.localName('Membre · 4821', true) === 'Member · 4821');
  check('vrai nom jamais touché ; absent = « Un membre » / « A member »', email.localName('Alexandre', true) === 'Alexandre' && email.localName(null, true) === 'A member' && email.localName(null, false) === 'Un membre');
  check('récapitulatifs : le nom est rendu avec localName (notes et ajouts)', (notify.match(/localName\(/g) || []).length >= 2 && !/n\.authorName \|\| \(en/.test(notify));
  check('libellés des ajouts : audio et montage présents, FR et EN', /audio: 'audio'/.test(notify) && /montage: 'montage vidéo'/.test(notify) && /montage: 'video montage'/.test(notify));

  // ---------- project-notify : structure de l'envoi ----------
  check('envoi : un destinataire à la fois (claim_project_note_email / claim_project_asset_email), plus d\'ancien claim groupé', /claim_project_note_email/.test(notify) && /claim_project_asset_email/.test(notify) && !/rpc\('claim_due_/.test(notify));
  check('envoi : pause entre deux envois', /await sleep\(PAUSE_MS\)/.test(notify) && /PAUSE_MS = 600/.test(notify));
  check('envoi : nouvel essai et clé d\'idempotence via resendSend / idempotencyKey', /resendSend\(/.test(notify) && /idempotencyKey\(/.test(notify));
  check('envoi : échec = éléments rendus (release) ; exception = rendus aussi', (notify.match(/await release\(\)/g) || []).length >= 6 && /catch \(e\) \{ console\.error\('project-notify: récap notes', e\); await release\(\)/.test(notify));
  check('envoi : temps de la fonction borné, le reste est repris au passage suivant', /BUDGET_MS/.test(notify) && /remaining/.test(notify));
  check('invitation : ne reçoit ni lien ni en-tête de désinscription (e-mail transactionnel)', !/unsub/.test(notify.slice(notify.indexOf("if (body.action === 'invite')"), notify.indexOf("if (body.action === 'annotation')"))));
  check('note adressée immédiate : respecte le réglage et porte le lien', /recap_emails/.test(notify.slice(notify.indexOf("if (body.action === 'annotation')"))));
  const jwt = JSON.parse(read('supabase/functions/jwt-settings.json'));
  check('recap-unsubscribe classée sans vérification de passerelle', !!jwt['no-verify-jwt']['recap-unsubscribe']);
  const fn = read('supabase/functions/recap-unsubscribe/index.ts');
  check('recap-unsubscribe : signature vérifiée, GET sans effet, POST seulement', /readUnsubscribeToken\(/.test(fn) && /req\.method === 'GET'/.test(fn) && /apply_recap_emails/.test(fn));
  const pageU = read('desabonnement.html');
  check('page de désinscription : confirmation par un bouton, FR et EN, retour possible', /id="go"/.test(pageU) && /=== 'en'/.test(pageU) && /id="undo"/.test(pageU));
  check('Mon compte : case « recevoir les récapitulatifs » branchée', /recapEmailsToggle/.test(read('mon-compte.html')) && /set_my_recap_emails/.test(read('api/notification-prefs.js')) && /recapEmailsLabel/.test(read('layerpitch-i18n.js')));

  // ---------- Base : migration ----------
  let freshDb;
  try { ({ freshDb } = await import('./scripts/pglite-db.mjs')); }
  catch (e) { console.log('FAIL - PGlite absent : ' + e.message); process.exit(1); }
  const db = await freshDb();
  const U = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const val = async (sql, args) => Object.values((await q(sql, args))[0])[0];
  for (const n of [1, 2, 3]) { await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), `u${n}@x.test`]); await q(`insert into public.profiles (id, display_name) values ($1, $2) on conflict (id) do update set display_name = $2`, [U(n), 'Perso ' + n]); await q(`insert into public.composer_profiles (profile_id, plan) values ($1, 'pro')`, [U(n)]); }
  await db.query(`update public.beta_program set full_access = false`);
  await db.query(`update public.feature_flags set released = true where key in ('projects', 'project_track_notes', 'project_note_threads', 'project_asset_digest')`);
  await as(1);
  const pj = await val(`select public.create_project('OST')`);
  const link = (await val(`select public.add_project_asset($1, '{"kind":"link","url":"https://exemple.com/ref"}'::jsonb, true)`, [pj])).id;
  for (const n of [2, 3]) { await as(1); const inv = await val(`select public.invite_project_member($1, $2)`, [pj, `u${n}@x.test`]); await as(n); await q(`select public.respond_project_invitation($1, true)`, [inv]); }
  const note = (n, body, to) => as(n).then(() => val(`select public.add_project_annotation($1, 'asset', $2, 5, $3, $4)`, [pj, link, body, to ? U(to) : null]));
  const pending = async uid => q(`select id from public.project_notifications where profile_id = $1 and kind = 'annotation'`, [U(uid)]);
  const due = async () => (await val(`select public.list_due_project_note_emails()`));

  // 1. Note supprimée
  const a1 = await note(1, 'À supprimer', 2);
  await as(3); const rep0 = await val(`select public.add_project_reply($1, 'Réponse du tiers')`, [a1]);
  check('la note adressée a sa ligne de cloche', (await pending(2)).length >= 1);
  check('la réponse du tiers prévient l\'auteur de la note de tête (cloche)', (await pending(1)).length === 1);
  await as(1); await q(`select public.delete_project_annotation($1)`, [a1]);
  check('note supprimée : sa ligne de cloche disparaît', (await pending(2)).length === 0);
  check('note supprimée : les lignes de cloche de ses RÉPONSES disparaissent aussi', (await pending(1)).length === 0);
  check('note supprimée : plus aucun e-mail dû', (await due()).length === 0);
  check('note supprimée : la réponse a disparu avec elle', (await q(`select 1 from public.project_annotations where id = $1`, [rep0])).length === 0);
  // Existence au moment de l'envoi : ligne de cloche qui survit (créée à la main) mais note disparue.
  const a2 = await note(1, 'Fantôme', 2);
  await q(`alter table public.project_annotations disable trigger project_annotations_purge_notifications`);
  await as(1); await q(`select public.delete_project_annotation($1)`, [a2]);
  await q(`alter table public.project_annotations enable trigger project_annotations_purge_notifications`);
  check('ligne orpheline : rien n\'est dû', (await due()).length === 0);
  check('ligne orpheline : le claim ne renvoie rien (existence vérifiée à l\'envoi)', (await val(`select public.claim_project_note_email($1, $2)`, [U(2), pj])) === null);
  // Nettoyage de l'existant : rejouer la partie « delete orphelines » de la migration.
  await q(`delete from public.project_notifications n where n.kind = 'annotation' and n.payload ? 'annotationId' and not exists (select 1 from public.project_annotations a where a.id::text = n.payload->>'annotationId')`);
  check('nettoyage des orphelines', (await pending(2)).length === 0);

  // 2. Désinscription
  const a3 = await note(1, 'Garde-moi', 2);
  const a4 = await note(1, 'Garde-moi aussi', 2);
  let d = await due();
  check('note vivante : un e-mail dû pour la personne', d.length === 1 && d[0].profileId === U(2));
  await q(`select public.apply_recap_emails($1, false)`, [U(2)]);
  check('désinscrite : plus rien de dû', (await due()).length === 0);
  check('désinscrite : le claim ne renvoie rien (réglage relu avant chaque envoi)', (await val(`select public.claim_project_note_email($1, $2)`, [U(2), pj])) === null);
  check('désinscrite : la cloche garde la note', (await pending(2)).length === 2);
  check('réglage par personne : l\'autre membre n\'est pas touché', (await val(`select recap_emails from public.profiles where id = $1`, [U(3)])) === true);
  await as(2);
  check('Mon compte : lecture du réglage', (await val(`select public.get_my_recap_emails()`)) === false);
  await q(`select public.set_my_recap_emails(true)`);
  check('Mon compte : réactivé', (await val(`select public.get_my_recap_emails()`)) === true);
  check('réactivé : l\'arriéré d\'avant ne repart pas', (await due()).length === 0);
  const a5 = await note(1, 'Nouvelle après réactivation', 2);
  d = await due();
  check('réactivé : ce qui arrive ensuite repart', d.length === 1);
  await as(2);
  let denied = false; try { await db.query(`set role authenticated`); await db.query(`select public.apply_recap_emails($1, false)`, [U(3)]); } catch (e) { denied = true; } await db.query(`reset role`);
  check('un compte connecté ne peut pas désinscrire un autre compte (apply réservée au serveur)', denied);

  // 3. Envoi destinataire par destinataire
  const a6 = await note(1, 'Pour Perso 3', 3);
  d = await due();
  check('deux destinataires dus', d.length === 2);
  const c2 = await val(`select public.claim_project_note_email($1, $2)`, [U(2), pj]);
  check('claim d\'une personne : ses notes seulement (2 : « Nouvelle » et les anciennes déjà marquées exclues)', c2 && c2.profileId === U(2) && c2.notices.length === 1 && c2.notices[0].excerpt === 'Nouvelle après réactivation');
  check('interruption après le premier : l\'autre destinataire est toujours dû, rien perdu', (await due()).length === 1 && (await due())[0].profileId === U(3));
  await q(`select public.release_project_note_emails($1)`, [c2.notices.map(n => n.id)]);
  check('échec d\'envoi : la personne redevient due au passage suivant', (await due()).length === 2);
  check('claim vide quand tout est parti (pas de doublon)', await (async () => { await val(`select public.claim_project_note_email($1, $2)`, [U(2), pj]); return (await val(`select public.claim_project_note_email($1, $2)`, [U(2), pj])) === null; })());
  const old = await val(`select public.claim_due_project_note_emails()`);
  check('ancienne entrée claim_due_* : même forme (liste), via les nouvelles', Array.isArray(old) && old.length === 1 && old[0].profileId === U(3));

  // Ajouts : désinscription + reprise
  await as(1); await q(`select public.mark_project_seen($1)`, [pj]);
  await as(2); await q(`select public.mark_project_seen($1)`, [pj]);
  await as(3); await q(`select public.mark_project_seen($1)`, [pj]);
  await new Promise(r => setTimeout(r, 20));
  await as(3); await q(`select public.add_project_asset($1, '{"kind":"link","url":"https://youtu.be/a","title":"Trailer"}'::jsonb, false)`, [pj]);
  check('ajouts : dus pour les deux autres', (await val(`select public.list_due_project_asset_emails()`)).length === 2);
  await q(`select public.apply_recap_emails($1, false)`, [U(2)]);
  const dueA = await val(`select public.list_due_project_asset_emails()`);
  check('ajouts : une personne désinscrite n\'est plus due', dueA.length === 1 && dueA[0].profileId === U(1));
  const ca = await val(`select public.claim_project_asset_email($1, $2)`, [U(1), pj]);
  check('ajouts : claim d\'une personne, avec la borne « through » pour la clé d\'idempotence', ca && ca.items.length === 1 && !!ca.through);
  await q(`select public.release_project_asset_email($1, $2, $3)`, [U(1), pj, ca.since]);
  check('ajouts : échec rendu, repart', (await val(`select public.list_due_project_asset_emails()`)).length === 1);
  await q(`select public.apply_recap_emails($1, true)`, [U(2)]);
  check('ajouts : réactivé, l\'arriéré ne repart pas', (await val(`select public.list_due_project_asset_emails()`)).every(x => x.profileId !== U(2)));

  // 4. Mineur : réponse de l'auteur sur sa propre note
  await q(`delete from public.project_notifications`);
  const own = await note(1, 'Ma note à moi', null);
  await as(2); await val(`select public.add_project_reply($1, 'Réponse de Perso 2')`, [own]);
  await q(`delete from public.project_notifications`);
  await as(1); await val(`select public.add_project_reply($1, 'Je réponds à mon propre fil')`, [own]);
  check('réponse de l\'auteur sur sa note : l\'autre participant du fil est prévenu', (await pending(2)).length === 1);
  check('… sans prévenir l\'auteur lui-même ni un membre absent du fil', (await pending(1)).length === 0 && (await pending(3)).length === 0);
  const priv = await as(1).then(() => val(`select public.add_project_annotation($1, 'asset', $2, 5, 'Privée', null, null, true)`, [pj, link]));
  await q(`delete from public.project_notifications`);
  await val(`select public.add_project_reply($1, 'Réponse privée')`, [priv]);
  check('note privée : aucune cloche', (await q(`select 1 from public.project_notifications`)).length === 0);

  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
