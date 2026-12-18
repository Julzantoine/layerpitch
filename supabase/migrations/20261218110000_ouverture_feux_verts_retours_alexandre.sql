-- Ouverture à tous (18/12/2026, demande de Jules-Antoine « on ouvre tout ce qui a été fait ces derniers jours »).
-- Feux verts encore fermés pour les lots 6, 8 et 10 des retours d'Alexandre (Kou de Maître), plus les notes de morceau,
-- l'ajout groupé de musique, la trace « Retiré par le compositeur » et le transfert d'un Projet à un studio.
-- Les conditions admin codées en dur (S.lot7, S.lot9, onglet Musique en 4 blocs, leçons) sont retirées dans le code, dans le même lot.
-- NON appliquée tant que Jules-Antoine n'a pas dit « dcpf ».
-- Relecture du 18/12 (3) : pas de rafale au premier passage du récapitulatif des ajouts. Chaque membre actif part d'un repère à maintenant :
-- seuls les ajouts faits APRÈS l'ouverture seront signalés par e-mail (la cloche garde l'historique).
-- Rejouable (relecture du 18/12) : le repère n'est posé qu'au premier passage, tant que le feu vert est encore fermé ; rejouée, la migration ne masque pas les ajouts en attente.
do $do$
begin
  if exists (select 1 from public.feature_flags where key = 'project_asset_digest' and released = false) then
    insert into public.project_asset_digest_sent (profile_id, project_id, sent_through)
      select distinct m.profile_id, m.project_id, now()
        from (select p.id as project_id, p.created_by as profile_id from public.projects p where p.created_by is not null
              union select pm.project_id, pm.profile_id from public.project_members pm where pm.status = 'active' and pm.profile_id is not null) m
    on conflict (profile_id, project_id) do update set sent_through = greatest(public.project_asset_digest_sent.sent_through, excluded.sent_through);
  end if;
end
$do$;

update public.feature_flags
   set released = true, released_at = now()
 where key in ('invite_window', 'project_note_threads', 'project_asset_digest',
               'project_track_notes', 'project_music_import', 'project_retired_trace', 'project_transfer')
   and released = false;

-- Relecture du 18/12 (1) : add_project_reply copiait l'adresse e-mail de l'auteur dans la notification (lisible par son destinataire).
-- On garde l'identifiant, comme le lot 5 (display_names) pour les autres notifications, puis on nettoie les lignes déjà créées.
create or replace function public.add_project_reply(p_parent_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare r record; v_id uuid;
begin
  select * into r from public.project_annotations where id = p_parent_id;
  if not found then raise exception 'Note introuvable'; end if;
  perform public.assert_project_role(r.project_id);
  if r.private and r.author_id is distinct from auth.uid() then raise exception 'Note introuvable'; end if;
  if not public.project_note_threads_open(r.project_id) then raise exception 'Les réponses aux notes ne sont pas encore ouvertes' using hint = 'locked'; end if;
  if r.parent_id is not null then raise exception 'On répond à la note de tête, pas à une réponse'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Réponse vide'; end if;
  insert into public.project_annotations (project_id, author_id, addressee_id, target_type, target_id, at_seconds, body, private, parent_id)
  values (r.project_id, auth.uid(), case when r.private or r.author_id = auth.uid() then null else r.author_id end, r.target_type, r.target_id, null, trim(p_body), r.private, p_parent_id)
  returning id into v_id;
  -- Le fil se rouvre quand on y répond.
  if r.resolved_at is not null then
    update public.project_annotations set resolved_at = null, resolved_by = null where id = p_parent_id or parent_id = p_parent_id;
  end if;
  if r.author_id is not null and r.author_id <> auth.uid() and not r.private and public.project_role(r.project_id, r.author_id) is not null then
    insert into public.project_notifications (profile_id, project_id, kind, payload)
    values (r.author_id, r.project_id, 'annotation', jsonb_build_object('annotationId', v_id, 'targetType', r.target_type, 'targetId', r.target_id,
      'excerpt', left(trim(p_body), 140), 'authorId', auth.uid(), 'reply', true, 'recap', true));
  end if;
  if not r.private then perform public.log_project_activity(r.project_id, 'annotation_added', jsonb_build_object('targetType', r.target_type, 'reply', true)); end if;
  return v_id;
end;
$$;

update public.project_notifications n set payload = (n.payload - 'authorEmail')
    || jsonb_strip_nulls(jsonb_build_object('authorId', (select u.id from auth.users u where lower(u.email) = lower(n.payload->>'authorEmail') limit 1)))
  where n.payload ? 'authorEmail';
