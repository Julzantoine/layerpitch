// Suppression de compte (migration 20260929070000) : demande, annulation, délai de 30 jours, ce qui est effacé, ce qui est
// gardé parce que vendu à des tiers, blocages, file des fichiers R2 — et garde-fou : chaque lien de clé étrangère vers un
// compte doit avoir une règle connue ici (sinon un futur ajout de table pourrait bloquer ou laisser des données).
// Base jetable PGlite.
(async () => {
  process.on('unhandledRejection', e => { console.log('FAIL - erreur inattendue : ' + (e && e.message)); process.exit(1); });
  let freshDb;
  try { ({ freshDb } = await import('./scripts/pglite-db.mjs')); }
  catch (e) { console.log('FAIL - PGlite absent : lancer « npm install » une fois (' + e.message + ')'); process.exit(1); }
  const db = await freshDb();
  let failures = 0;
  const check = (label, cond) => { console.log((cond ? 'OK  ' : 'FAIL') + ' - ' + label); if (!cond) failures++; };
  const U = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const as = n => db.query(`select set_config('test.uid', $1, false)`, [n ? U(n) : '']);
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const one = async (sql, args) => Object.values((await q(sql, args))[0])[0];
  const count = (t, where, args) => one(`select count(*)::int from public.${t} ${where ? 'where ' + where : ''}`, args);
  const fails = async (sql, args, re) => { try { await db.query(sql, args); return false; } catch (e) { return re ? re.test(e.message) : true; } };
  const mk = async (n, email) => { await q(`insert into auth.users (id, email) values ($1, $2)`, [U(n), email]); await q(`insert into public.profiles (id) values ($1) on conflict do nothing`, [U(n)]); };

  // ---- Garde-fou : toute clé étrangère vers un compte a une règle connue ----
  const HANDLED = new Set(`
    account_entitlement_overrides.profile_id admin_message_emails.profile_id admin_messages.recipient_id admins.profile_id album_contributors.profile_id
    album_payouts.beneficiary_profile_id album_purchases.buyer_id album_rights_holders.holder_profile_id album_track_settings.buyer_id album_fan_prefs.buyer_id album_track_versions.buyer_id
    album_tracks.added_by albums.seller_id composer_profiles.profile_id fan_profiles.profile_id invites.user_id invites.invited_by invoices.beneficiary_profile_id
    pack_purchases.studio_id playlists.buyer_id project_activity.actor_id project_albums.linked_by project_annotations.resolved_by project_annotations.addressee_id
    project_annotations.author_id project_assets.created_by project_files.uploaded_by project_game_access.created_by project_game_lines.created_by project_game_line_versions.created_by project_members.profile_id project_members.invited_by project_messages.author_id
    project_moodboard_pins.pinned_by project_notifications.profile_id project_reads.profile_id project_asset_digest_sent.profile_id invite_send_log.actor_id project_shared_packs.shared_by project_snapshots.created_by
    project_vitrines.created_by project_maps.created_by project_map_publications.created_by project_sections.created_by project_section_assets.added_by project_section_pins.pinned_by project_section_messages.author_id project_section_follows.profile_id project_tasks.created_by project_tasks.assignee_id project_tasks.done_by project_appearance.updated_by projects.owner_profile_id projects.created_by studio_credit_ledger.actor_id studio_members.profile_id studio_profiles.profile_id
    profiles.id
    ad_reel_folders.owner_id ad_reels.owner_id adreel_sends.owner_id ad_reel_contacts.owner_id media_prefix_claims.composer_id media_prefix_claims.studio_id admin_message_reads.composer_id analytics_events.owner_id collections.owner_id composer_handle_aliases.composer_id
    assistant_tokens.composer_id pending_imports.composer_id composer_directory_tags.composer_id composer_videos.owner_id contact_messages.owner_id credit_payouts.composer_id invoices.composer_id packs.owner_id settings.owner_id sfx_folders.owner_id
    audio_file_versions.owner_id sfx_library.owner_id socials.owner_id track_folders.owner_id tracks.owner_id video_capture_versions.owner_id video_captures.owner_id video_export_history.owner_id
    composer_videos.owner_studio_id video_captures.owner_studio_id video_capture_versions.owner_studio_id video_export_history.owner_studio_id
    media_files.owner_composer_id media_files.owner_studio_id
    projects.transfer_to projects.former_owner_id
    invoices.studio_id projects.owner_studio_id studio_credit_ledger.studio_id studio_custom_packs.studio_id studio_members.studio_id`.split(/\s+/).filter(Boolean));
  const fks = await q(`select c.conrelid::regclass::text as tbl, a.attname as col from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
    where c.contype = 'f' and c.confrelid::regclass::text in ('profiles', 'auth.users', 'composer_profiles', 'studio_profiles')`);
  const unknown = fks.map(f => f.tbl + '.' + f.col).filter(k => !HANDLED.has(k));
  check('garde-fou : aucune clé étrangère vers un compte sans règle de suppression (' + (unknown.join(', ') || 'ok') + ')', unknown.length === 0);

  // ---- Jeu d'essai ----
  for (const [n, e] of [[1, 'vendeur'], [2, 'acheteur'], [3, 'membre'], [4, 'studio'], [5, 'admin'], [6, 'equipier']]) await mk(n, e + '@x.test');
  const c1 = (await q(`insert into public.composer_profiles (profile_id, handle, stripe_customer_id, stripe_subscription_id, billing_legal_name) values ($1, 'jean', 'cus_1', 'sub_1', 'Jean SARL') returning id`, [U(1)]))[0].id;
  const s4 = (await q(`insert into public.studio_profiles (profile_id, display_name) values ($1, 'Studio X') returning id`, [U(4)]))[0].id;
  await q(`insert into public.admins (profile_id) values ($1)`, [U(5)]);
  await q(`insert into public.tracks (id, owner_id, title, mode) values ('tS', $1, 'Vendu album', 'static'), ('tU', $1, 'Invendu', 'static'), ('tP', $1, 'Vendu pack', 'static')`, [c1]);
  await q(`insert into public.sfx_library (id, owner_id, title) values ('sfS', $1, 'Sfx vendu'), ('sfU', $1, 'Sfx invendu')`, [c1]);
  await q(`insert into public.albums (id, seller_id, seller_role, title, buyable, price_eur_cents, illustration) values ('alS', $1, 'composer', 'Album vendu', true, 500, $2), ('alU', $1, 'composer', 'Album invendu', true, 500, null), ('alT', $1, 'composer', 'Album test', true, 500, null)`, [U(1), c1 + '/album-alS.png']);
  await q(`insert into public.album_tracks (album_id, track_id, position) values ('alS', 'tS', 0), ('alU', 'tU', 0), ('alT', 'tU', 0)`);
  await q(`insert into public.album_purchases (buyer_id, album_id, price_paid, is_test) values ($1, 'alS', 5, false), ($2, 'alT', 0, true)`, [U(2), U(1)]);
  await q(`insert into public.packs (id, owner_id, title, buyable, price_eur_cents, illustration) values ('pkS', $1, 'Pack vendu', true, 500, $2), ('pkU', $1, 'Pack invendu', true, 500, null)`, [c1, c1 + '/pack-pkS.png']);
  await q(`insert into public.pack_tracks (pack_id, track_id, position) values ('pkS', 'tP', 0), ('pkU', 'tU', 0)`);
  await q(`insert into public.pack_sfx (pack_id, sfx_id, position) values ('pkS', 'sfS', 0)`);
  const pp = (await q(`insert into public.pack_purchases (studio_id, pack_id, price_paid) values ($1, 'pkS', 5) returning id`, [U(2)]))[0].id;
  await q(`insert into public.invoices (purchase_id, composer_id, invoice_number, document_type, pdf_storage_path, seller_snapshot, buyer_snapshot, amount_ttc) values ($1, $2, 'F-1', 'facture', 'invoices/f1.pdf', '{"nom":"Jean SARL"}'::jsonb, '{}'::jsonb, 5)`, [pp, c1]);
  await q(`insert into public.ad_reels (id, owner_id, label, profile, blocks) values ('r1', $1, 'R', '{}'::jsonb, '[]'::jsonb)`, [c1]);
  await q(`insert into public.ad_reel_tracks (ad_reel_id, track_id, position, owner_id) values ('r1', 'tU', 0, $1)`, [c1]);
  await q(`insert into public.socials (id, platform, owner_id) values ('so1', 'x', $1)`, [c1]);
  await q(`insert into public.composer_videos (id, owner_id, file) values ('v1', $1, 'a.mp4')`, [c1]);
  await q(`insert into public.contact_messages (owner_id, ad_reel_id, ad_reel_label, sender_name, sender_email) values ($1, 'r1', 'R', 'Bob', 'b@x.test')`, [c1]);
  await q(`insert into public.playlists (buyer_id) values ($1)`, [U(1)]);
  await q(`insert into public.fan_profiles (profile_id) values ($1) on conflict do nothing`, [U(1)]);
  // Projets : p1 (avec un membre actif -> transmis), p2 (seul -> supprimé, fichier en file), p3 (à quelqu'un d'autre, le compte y est membre)
  await q(`insert into public.projects (id, title, owner_kind, owner_profile_id, created_by) values ('11111111-1111-1111-1111-111111111111', 'P1', 'composer', $1, $1), ('22222222-2222-2222-2222-222222222222', 'P2', 'composer', $1, $1), ('33333333-3333-3333-3333-333333333333', 'P3', 'composer', $2, $2)`, [U(1), U(3)]);
  await q(`insert into public.project_members (project_id, email, profile_id, status, joined_at) values ('11111111-1111-1111-1111-111111111111', 'membre@x.test', $1, 'active', now()), ('33333333-3333-3333-3333-333333333333', 'vendeur@x.test', $2, 'active', now())`, [U(3), U(1)]);
  await q(`insert into public.project_files (project_id, path, mime_type, size_bytes, status) values ('22222222-2222-2222-2222-222222222222', 'projects/p2/f.png', 'image/png', 10, 'ready')`);
  await q(`insert into public.project_messages (project_id, author_id, body) values ('33333333-3333-3333-3333-333333333333', $1, 'coucou')`, [U(1)]);

  // Données « annexes » du compositeur (audit vie privée du 9/12, B1/I2) : tout doit partir à la suppression, rien ne doit rester.
  await q(`insert into public.adreel_sends (owner_id, ad_reel_id, code, studio, person, note) values ($1, 'r1', 'code0001abcd', 'Studio Y', 'Marie Dupont', 'à relancer')`, [c1]);
  await q(`insert into public.ad_reel_contacts (owner_id, ad_reel_id, email) values ($1, 'r1', 'marie@studio-y.test')`, [c1]);
  await q(`insert into public.ad_reel_access_failures (owner_id, ad_reel_id, ip) values ($1, 'r1', '203.0.113.7')`, [c1]);
  const tok = (await q(`insert into public.assistant_tokens (composer_id, token_prefix, token_hash, expires_at) values ($1, 'lp_x', 'hash1', now() + interval '1 day') returning id`, [c1]))[0].id;
  await q(`insert into public.pending_imports (composer_id, token_id, title, files) values ($1, $2, 'Import', '[{"id":"f1","name":"a.wav","path":"incoming/imp1/a.wav","status":"uploaded"}]'::jsonb)`, [c1, tok]);
  await q(`insert into public.assistant_audit_log (composer_id, token_id, action) values ($1, $2, 'import')`, [c1, tok]);
  const tag = (await q(`insert into public.directory_tags (key, label) values ('cinema', 'Cinéma') returning id`))[0].id;
  await q(`insert into public.composer_directory_tags (composer_id, tag_id) values ($1, $2)`, [c1, tag]);
  await q(`update public.composer_profiles set directory_photo_frame = '{"x":1}'::jsonb, directory_tags_saved = true where id = $1`, [c1]);
  await q(`update public.profiles set onboarding_profile = '{"metier":"compositeur"}'::jsonb, home_prefs = '{"a":1}'::jsonb where id = $1`, [U(1)]);
  const lk = (await q(`insert into public.review_links (track_id, slug, salt, iterations, secret_hash) values ('tS', 'lien-ts', 's', 1, 'h') returning id`))[0].id;
  await q(`insert into public.review_comments (link_id, track_id, version_key, author, body) values ($1, 'tS', 'v1', 'Relecteur Paul', 'super')`, [lk]);
  await q(`insert into public.access_requests (email, source) values ('vendeur@x.test', 'landing'), ('Vendeur@X.test ', 'landing'), ('autre@x.test', 'landing')`);
  await q(`insert into public.invites (email, user_id, invited_by) values ('Vendeur@x.test', null, $1), ('autre@x.test', null, $1)`, [U(5)]);

  // ---- Demande ----
  await as(1);
  check('feu vert fermé : un compte ordinaire ne peut pas demander', await fails(`select public.request_account_deletion('SUPPRIMER')`, [], /pas encore ouverte/));
  await db.query(`update public.feature_flags set released = true where key = 'account_deletion'`);
  check('confirmation incorrecte refusée', await fails(`select public.request_account_deletion('supprimer')`, [], /Confirmation incorrecte/));
  const when = await one(`select public.request_account_deletion('SUPPRIMER')`);
  const days = (new Date(when) - Date.now()) / 86400000;
  check('demande : suppression programmée dans 30 jours', days > 29.9 && days < 30.1);
  check('demande : les ventes s\'arrêtent tout de suite (albums et packs)', (await count('albums', `seller_id = $1 and buyable`, [U(1)])) === 0 && (await count('packs', `owner_id = $1 and buyable`, [c1])) === 0);
  check('demande : rien n\'est encore effacé', (await count('tracks', `owner_id = $1`, [c1])) === 3 && (await count('ad_reels', `owner_id = $1`, [c1])) === 1);
  check('état : demandé, date, sans blocage', (await one(`select public.account_deletion_status()`)).scheduledFor && (await one(`select public.account_deletion_status()->'blockers'`)).length === 0);
  await db.query(`select public.cancel_account_deletion()`);
  check('annulation : plus de suppression prévue', (await one(`select public.account_deletion_status()->>'scheduledFor'`)) === null);
  await one(`select public.request_account_deletion('SUPPRIMER')`);
  check('finalize avant l\'échéance : refusé', await fails(`select public.finalize_account_deletion($1)`, [U(1)], /non échue/));

  // ---- Échéance ----
  await db.query(`update public.profiles set deletion_scheduled_for = now() - interval '1 day' where id = $1`, [U(1)]);
  check('tâche planifiée : le compte échu est listé', (await q(`select * from public.due_account_deletions()`)).length === 1);
  const ext = await one(`select public.account_deletion_stripe_ids($1)`, [U(1)]);
  check('identifiants Stripe à résilier lus avant l\'anonymisation', ext.customers[0] === 'cus_1' && ext.subscriptions[0] === 'sub_1');
  await q(`insert into public.album_fan_prefs (buyer_id, album_id, dice) values ($1, 'alS', true), ($2, 'alS', true)`, [U(1), U(2)]); // préférences du dé : celles du compte supprimé partent, celles de l'acheteur restent
  const res = await one(`select public.finalize_account_deletion($1)`, [U(1)]);
  check('EFFACÉ : préférences du dé du compte supprimé ; GARDÉ : celles de l\'acheteur', (await count('album_fan_prefs', `buyer_id = $1`, [U(1)])) === 0 && (await count('album_fan_prefs', `buyer_id = $1`, [U(2)])) === 1);

  check('GARDÉ : album vendu (achat réel), hors vente', (await count('albums', `id = 'alS' and not buyable`)) === 1);
  check('GARDÉ : pack vendu, hors vente', (await count('packs', `id = 'pkS' and not buyable`)) === 1);
  check('GARDÉ : morceau de l\'album vendu, morceau du pack vendu et Sfx du pack vendu', (await count('tracks', `id in ('tS', 'tP')`)) === 2 && (await count('sfx_library', `id = 'sfS'`)) === 1);
  check('GARDÉ : l\'acheteur garde son achat', (await count('album_purchases', `buyer_id = $1 and album_id = 'alS'`, [U(2)])) === 1 && (await count('pack_purchases', `studio_id = $1`, [U(2)])) === 1);
  check('GARDÉ : facture et son PDF référencé (obligation comptable)', (await count('invoices', `invoice_number = 'F-1' and pdf_storage_path = 'invoices/f1.pdf'`)) === 1);
  check('ANONYMISÉ : profil vidé (identifiants, facturation, adresse publique)', await (async () => { const r = (await q(`select handle, stripe_customer_id, stripe_subscription_id, billing_legal_name, plan from public.composer_profiles where id = $1`, [c1]))[0]; return r.handle === null && r.stripe_customer_id === null && r.stripe_subscription_id === null && r.billing_legal_name === null && r.plan === 'free'; })());
  check('ANONYMISÉ : compte marqué supprimé, plus de courriels', (await count('profiles', `id = $1 and deleted_at is not null and suspended and not email_announcements`, [U(1)])) === 1);
  check('EFFACÉ : morceau, Sfx, album et pack non vendus', (await count('tracks', `id = 'tU'`)) === 0 && (await count('sfx_library', `id = 'sfU'`)) === 0 && (await count('albums', `id = 'alU'`)) === 0 && (await count('packs', `id = 'pkU'`)) === 0);
  check('EFFACÉ : album avec achat factice seulement', (await count('albums', `id = 'alT'`)) === 0 && (await count('album_purchases', `album_id = 'alT'`)) === 0);
  check('EFFACÉ : AdReels, réseaux sociaux, vidéos, messages de contact, liste de lecture, profil fan', (await count('ad_reels')) === 0 && (await count('socials')) === 0 && (await count('composer_videos')) === 0 && (await count('contact_messages')) === 0 && (await count('playlists', `buyer_id = $1`, [U(1)])) === 0 && (await count('fan_profiles', `profile_id = $1`, [U(1)])) === 0);
  check('EFFACÉ (B1) : envois d\'AdReel (destinataire, studio, note), e-mails de contact des AdReels, adresses IP des freins', (await count('adreel_sends')) === 0 && (await count('ad_reel_contacts')) === 0 && (await count('ad_reel_access_failures')) === 0);
  check('EFFACÉ (B1) : jetons, imports et journal de l\'assistant ; étiquettes d\'annuaire', (await count('assistant_tokens')) === 0 && (await count('pending_imports')) === 0 && (await count('assistant_audit_log')) === 0 && (await count('composer_directory_tags')) === 0);
  check('EFFACÉ (B1) : lien de relecture du morceau vendu et noms des relecteurs', (await count('review_links')) === 0 && (await count('review_comments')) === 0);
  check('EFFACÉ (B1) : champs restants du profil (réponses d\'accueil, préférences, cadrage de la photo d\'annuaire)', await (async () => { const p = (await q(`select onboarding_profile, home_prefs from public.profiles where id = $1`, [U(1)]))[0]; const cp = (await q(`select directory_photo_frame, directory_tags_saved from public.composer_profiles where id = $1`, [c1]))[0]; return p.onboarding_profile === null && Object.keys(p.home_prefs).length === 0 && cp.directory_photo_frame === null && cp.directory_tags_saved === false; })());
  check('EFFACÉ (I2) : demandes d\'accès faites avec l\'adresse du compte (casse et espaces ignorés) ; celle d\'une autre personne reste', (await count('access_requests', `lower(trim(email)) = 'vendeur@x.test'`)) === 0 && (await count('access_requests', `email = 'autre@x.test'`)) === 1);
  check('EFFACÉ (I2) : invitations envoyées à l\'adresse du compte ; celle d\'une autre adresse reste', (await count('invites', `lower(trim(email)) = 'vendeur@x.test'`)) === 0 && (await count('invites', `email = 'autre@x.test'`)) === 1);
  await mk(7, 'x7@x.test'); await q(`update auth.users set email = null where id = $1`, [U(7)]);
  check('adresse de connexion absente : le complément passe sans erreur et ne touche personne d\'autre', await (async () => { try { await db.query(`select public.finalize_account_deletion_leftovers($1)`, [U(7)]); } catch (e) { return false; } return (await count('access_requests', `email = 'autre@x.test'`)) === 1; })());
  check('PROJETS : celui qui a un autre membre actif est transmis (et le membre en devient propriétaire)', (await one(`select owner_profile_id from public.projects where id = '11111111-1111-1111-1111-111111111111'`)) === U(3) && (await count('project_members', `project_id = '11111111-1111-1111-1111-111111111111'`)) === 0);
  check('PROJETS : celui où il était seul est supprimé', (await count('projects', `id = '22222222-2222-2222-2222-222222222222'`)) === 0 && (await count('project_files')) === 0);
  check('PROJETS : son adhésion au projet d\'un autre est retirée, son message reste sans nom', (await count('project_members', `profile_id = $1`, [U(1)])) === 0 && (await count('project_messages', `body = 'coucou'`)) === 1);
  const files = await q(`select bucket, prefix, keep_keys from public.account_deletion_files where profile_id = $1 order by bucket, prefix`, [U(1)]);
  const has = (b, p) => files.some(f => f.bucket === b && f.prefix === p);
  check('FICHIERS : audio du morceau invendu en file (seaux public ET privé), pas celui des morceaux vendus', has('public', 'audio/tU/') && has('private', 'audio/tU/') && !files.some(f => /audio\/(tS|tP|sfx-sfS)\//.test(f.prefix)));
  check('FICHIERS : Sfx invendu, vidéo, polices, fichier du Projet supprimé en file', has('public', 'audio/sfx-sfU/') && has('public', 'video/v1/') && has('public', 'fonts/' + c1 + '/') && has('private', 'projects/p2/f.png'));
  check('FICHIERS : images du compositeur en file SAUF les pochettes des albums et packs vendus', (files.find(f => f.prefix === 'images/' + c1 + '/') || { keep_keys: [] }).keep_keys.slice().sort().join() === ['images/' + c1 + '/album-alS.png', 'images/' + c1 + '/pack-pkS.png'].sort().join());
  check('FICHIERS : fichier déposé par l\'assistant et non ajouté, en file (seau privé)', has('private', 'incoming/imp1/a.wav'));
  check('résumé : ce qui est gardé', res.keptAlbums.join() === 'alS' && res.keptPacks.join() === 'pkS' && res.keptTracks.slice().sort().join() === 'tP,tS' && res.keptSfx.join() === 'sfS');
  check('le compte n\'est plus dans la liste des suppressions échues', (await q(`select * from public.due_account_deletions()`)).length === 0);
  check('finalize deux fois : refusé (déjà supprimé)', await fails(`select public.finalize_account_deletion($1)`, [U(1)], /non échue/));
  const todo = await q(`select id from public.pending_deletion_files(500)`);
  await db.query(`select public.mark_deletion_file_done($1)`, [todo[0].id]);
  check('file de fichiers : un fichier marqué fait sort de la liste à traiter', (await q(`select id from public.pending_deletion_files(500)`)).length === todo.length - 1);
  check('acheteur : peut encore lire l\'album vendu (droit d\'accès inchangé)', await (async () => { await as(2); return one(`select public.can_hear_track('tS')`); })());

  // ---- Preuve générale : rien ne reste attaché au compte supprimé, sauf ce qui est gardé exprès ----
  // Pour chaque clé étrangère vers un compte, on compte les lignes qui pointent encore vers le compte supprimé (profil, compositeur).
  // Seules celles de la liste KEPT peuvent rester ; toute autre ligne restante fait échouer le test (même si la table est « connue »).
  const KEPT = {
    'albums.seller_id': 'album vendu', 'album_purchases.buyer_id': 'achats faits', 'album_payouts.beneficiary_profile_id': 'versements (compta)',
    'album_tracks.added_by': 'morceau de l\'album vendu', 'album_rights_holders.holder_profile_id': 'co-ayant droit, passé en « self_pay »',
    'invoices.composer_id': 'factures (obligation comptable)', 'invoices.beneficiary_profile_id': 'factures', 'pack_purchases.studio_id': 'achats faits',
    'packs.owner_id': 'pack vendu', 'tracks.owner_id': 'morceaux vendus', 'sfx_library.owner_id': 'Sfx vendu',
    'media_prefix_claims.composer_id': 'réservation d\'identifiant de fichiers, sans donnée personnelle', 'media_prefix_claims.studio_id': 'idem',
    'credit_payouts.composer_id': 'versements (compta)', 'studio_credit_ledger.actor_id': 'registre de crédits (compta)', 'studio_credit_ledger.studio_id': 'idem',
    'audio_file_versions.owner_id': 'versions des morceaux vendus', 'composer_profiles.profile_id': 'profil anonymisé', 'studio_profiles.profile_id': 'profil anonymisé',
    'profiles.id': 'profil anonymisé (porte ce qui est vendu)', 'admin_messages.recipient_id': 'message de l\'équipe, sans donnée personnelle',
    'invites.invited_by': 'invitation envoyée par un administrateur', 'project_members.invited_by': 'projet d\'un autre', 'project_messages.author_id': 'message d\'un projet d\'autre, sans nom',
    'project_activity.actor_id': 'journal d\'un projet d\'autre', 'project_annotations.author_id': 'annotation dans le projet d\'un autre', 'project_annotations.resolved_by': 'idem',
    'project_annotations.addressee_id': 'idem', 'project_assets.created_by': 'projet transmis', 'project_files.uploaded_by': 'projet transmis',
    'project_moodboard_pins.pinned_by': 'projet transmis', 'project_shared_packs.shared_by': 'projet transmis', 'project_snapshots.created_by': 'projet transmis',
    'project_vitrines.created_by': 'projet transmis', 'project_maps.created_by': 'projet transmis', 'project_map_publications.created_by': 'projet transmis',
    'project_sections.created_by': 'projet transmis', 'project_section_assets.added_by': 'projet transmis', 'project_section_pins.pinned_by': 'projet transmis',
    'project_section_messages.author_id': 'projet transmis', 'project_tasks.created_by': 'projet transmis', 'project_tasks.assignee_id': 'projet transmis',
    'project_tasks.done_by': 'projet transmis', 'project_appearance.updated_by': 'projet transmis', 'projects.owner_profile_id': 'projet transmis ou supprimé',
    'projects.created_by': 'projet transmis', 'studio_members.profile_id': 'retiré', 'album_track_settings.buyer_id': 'retiré',
  };
  const dead = [U(1)];
  const refs = await q(`select c.conrelid::regclass::text as tbl, a.attname as col, c.confrelid::regclass::text as target from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
    where c.contype = 'f' and c.confrelid::regclass::text in ('profiles', 'auth.users', 'composer_profiles', 'studio_profiles')`);
  const leftovers = [];
  for (const f of refs) {
    const key = f.tbl + '.' + f.col;
    const ids = f.target === 'composer_profiles' ? [c1] : f.target === 'studio_profiles' ? [s4] : dead;
    const n = await one(`select count(*)::int from ${f.tbl} where ${f.col} = any($1::uuid[])`, [ids]);
    if (n > 0 && !(key in KEPT)) leftovers.push(key + ' (' + n + ')');
  }
  check('PREUVE : aucune ligne ne reste rattachée au compte supprimé, hors liste « gardé exprès » (' + (leftovers.join(', ') || 'ok') + ')', leftovers.length === 0);

  // ---- Blocages ----
  // Les messages sont vérifiés en entier : « malformed array literal: "last_admin" » (bogue du 31/10) contient aussi le code.
  const blockers = async () => { try { return (await one(`select public.account_deletion_status()->'blockers'`)).join(); } catch (e) { return 'ERREUR : ' + e.message; } };
  await as(5);
  check('dernier administrateur : l\'état se lit sans erreur et signale le blocage (seul admin, appel fait sur chaque page)', (await blockers()) === 'last_admin');
  check('dernier administrateur : suppression bloquée', await fails(`select public.request_account_deletion('SUPPRIMER')`, [], /^Suppression impossible : last_admin$/));
  await q(`insert into public.admins (profile_id) values ($1)`, [U(6)]);
  check('deux administrateurs : plus de blocage', (await blockers()) === '');
  await q(`delete from public.admins where profile_id = $1`, [U(6)]);
  await q(`insert into public.studio_members (studio_id, email, profile_id, status) values ($1, 'equipier@x.test', $2, 'active')`, [s4, U(6)]);
  await as(4);
  check('studio avec un équipier actif : l\'état se lit sans erreur et signale le blocage', (await blockers()) === 'studio_team');
  check('studio avec un équipier actif : bloqué jusqu\'au transfert de propriété', await fails(`select public.request_account_deletion('SUPPRIMER')`, [], /^Suppression impossible : studio_team$/));
  await as(1);
  check('compte déjà supprimé : l\'état se lit sans erreur et signale le blocage', (await blockers()) === 'already_deleted');
  await as(2);
  check('acheteur simple (sans contenu) : peut demander', !!(await one(`select public.request_account_deletion('SUPPRIMER')`)));

  // ---- Suppression immédiate par un admin (11/12, migration 20261211010000) ----
  await q(`alter table auth.users add column if not exists banned_until timestamptz`); // colonne Supabase absente de la base d'essai
  await mk(9, 'jetable');
  const c9 = (await q(`insert into public.composer_profiles (profile_id, handle) values ($1, 'jetable') returning id`, [U(9)]))[0].id;
  await q(`insert into public.albums (id, seller_id, seller_role, title, buyable, price_eur_cents) values ('al7', $1, 'composer', 'Album jetable', true, 500)`, [U(9)]);
  await as(3);
  check('admin : un compte non admin ne peut pas supprimer un autre compte', await fails(`select public.admin_schedule_account_deletion($1)`, [U(9)], /réservé aux admins/));
  await as(5);
  check('admin : ne peut pas se supprimer lui-même par cette voie', await fails(`select public.admin_schedule_account_deletion($1)`, [U(5)], /propre compte/));
  check('admin : mêmes blocages que la demande normale (studio avec équipe)', await fails(`select public.admin_schedule_account_deletion($1)`, [U(4)], /^Suppression impossible : studio_team$/));
  check('admin : compte déjà supprimé refusé', await fails(`select public.admin_schedule_account_deletion($1)`, [U(1)], /déjà supprimé/));
  await q(`select public.admin_schedule_account_deletion($1)`, [U(9)]);
  check('admin : la suppression est échue tout de suite (pas de délai de 30 jours)', (await q(`select 1 from public.due_account_deletions() d where d = $1`, [U(9)])).length === 1);
  check('admin : ventes arrêtées tout de suite', (await one(`select buyable from public.albums where id = 'al7'`)) === false);
  check('admin : le compte apparaît encore dans la liste avant le traitement', (await q(`select 1 from public.admin_list_accounts('jetable')`)).length === 1);
  await as(null);
  await q(`select public.finalize_account_deletion($1)`, [U(9)]);
  check('admin : la finalisation efface le compte (date de suppression posée, album invendu effacé)', !!(await one(`select deleted_at from public.profiles where id = $1`, [U(9)])) && (await count('albums', `id = 'al7'`)) === 0);
  await as(5);
  check('admin : la liste des comptes ne montre plus les comptes supprimés', (await q(`select 1 from public.admin_list_accounts(null) where profile_id in ($1, $2)`, [U(9), U(1)])).length === 0);
  check('admin : la liste montre toujours les autres comptes', (await q(`select 1 from public.admin_list_accounts(null) where profile_id = $1`, [U(2)])).length === 1);
  void c9;

  console.log(failures ? `\n${failures} échec(s)` : '\nTout est bon.');
  process.exit(failures ? 1 : 0);
})();
