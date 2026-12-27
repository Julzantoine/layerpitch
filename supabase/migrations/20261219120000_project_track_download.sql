-- LayerPitch — télécharger un morceau d'un Projet (19/12, demande de Jules-Antoine).
--
-- Un morceau LayerPitch placé dans un Projet n'avait aucun bouton « Télécharger » (seuls les fichiers déposés et les Sfx non protégés en
-- avaient). Règle voulue : le compositeur du morceau décide, PAR MORCEAU ET PAR PROJET, d'autoriser l'équipe à le télécharger
-- (project_assets.team_download, défaut faux). Le morceau reste protégé partout ailleurs (AdReels, packs, albums : rien ne change).
--   * Autoriser : seulement le compositeur du morceau (tracks.owner_id), et seulement si le feu vert est ouvert pour lui ou pour le
--     créateur du Projet. Retirer l'autorisation reste possible même feu vert fermé.
--   * can_download_track_in_project(morceau) : vrai si l'appelant est membre d'un Projet où le morceau est autorisé au
--     téléchargement (et non retiré). Utilisé par l'Edge Function track-audio-url, qui délivre alors les liens signés du morceau
--     protégé (télécharger suppose d'écouter : les membres l'écoutent donc aussi dans le Projet).
-- Feu vert « project_track_download », admin seulement jusqu'au feu vert (comme project_music_import).

insert into public.feature_flags (key, description) values
  ('project_track_download', 'Télécharger un morceau d''un Projet (19/12) — le compositeur autorise l''équipe, morceau par morceau ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;

alter table public.project_assets add column if not exists team_download boolean not null default false;

create or replace function public.project_track_download_open(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.feature_released('project_track_download', auth.uid())
      or coalesce((select public.feature_released('project_track_download', p.created_by) from public.projects p where p.id = p_project_id), false);
$$;
revoke execute on function public.project_track_download_open(uuid) from public, anon;
grant execute on function public.project_track_download_open(uuid) to authenticated;

create or replace function public.set_track_team_download(p_asset_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_project uuid; v_track text; v_owner uuid; v_title text;
begin
  select project_id, track_id, title into v_project, v_track, v_title from public.project_assets where id = p_asset_id and retired_at is null;
  if v_project is null or v_track is null then raise exception 'Morceau introuvable dans ce Projet'; end if;
  perform public.assert_project_role(v_project);
  select owner_id into v_owner from public.tracks where id = v_track;
  if v_owner is null or v_owner is distinct from public.current_composer_id() then
    raise exception 'Seul le compositeur du morceau peut autoriser son téléchargement';
  end if;
  if p_on and not public.project_track_download_open(v_project) then raise exception 'Cette fonction n''est pas encore ouverte'; end if;
  update public.project_assets set team_download = p_on where id = p_asset_id;
  perform public.log_project_activity(v_project, case when p_on then 'asset_download_on' else 'asset_download_off' end,
    jsonb_build_object('title', coalesce(v_title, ''), 'assetId', p_asset_id));
end;
$$;
revoke execute on function public.set_track_team_download(uuid, boolean) from public, anon;
grant execute on function public.set_track_team_download(uuid, boolean) to authenticated;

create or replace function public.can_download_track_in_project(p_track_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from public.project_assets x
    where x.track_id = p_track_id and x.team_download and x.retired_at is null
      and public.project_role(x.project_id, auth.uid()) is not null);
$$;
revoke execute on function public.can_download_track_in_project(text) from public, anon;
grant execute on function public.can_download_track_in_project(text) to authenticated;

-- get_project_content (repris de 20261218040000_note_threads.sql) : + teamDownload (autorisé pour l'équipe), trackProtected, trackMine.
create or replace function public.get_project_content(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_retired boolean;
begin
  perform public.assert_project_role(p_project_id);
  v_retired := public.feature_released('project_retired_trace', auth.uid());
  return jsonb_build_object(
    'assets', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'origin', x.origin, 'title', x.title, 'body', x.body,
        'url', x.url, 'fileId', x.file_id, 'coverFileId', x.cover_file_id, 'fileName', f.original_name, 'fileSize', f.size_bytes, 'mimeType', f.mime_type, 'trackId', x.track_id, 'packId', x.pack_id,
        'albumId', x.album_id, 'montageId', x.montage_id, 'montageTitle', vc.title, 'trackTitle', t.title, 'packTitle', k.title, 'albumTitle', al.title, 'preview', x.preview,
        'sfxId', x.sfx_id, 'sfxTitle', sx.title,
        'retiredAt', x.retired_at, 'retiredKind', x.retired_kind, 'teamDownload', x.team_download, 'trackProtected', t.protected, 'trackMine', (t.owner_id is not null and t.owner_id = public.current_composer_id()),
        'createdAt', x.created_at, 'authorName', public.person_name(x.created_by), 'authorKind', public.person_kind(x.created_by),
        'pinned', pin.asset_id is not null, 'starred', coalesce(pin.starred, false),
        'notes', (select count(*) from public.project_annotations a where a.target_type = 'asset' and a.target_id = x.id::text
          and (not a.private or a.author_id = auth.uid())))
        order by x.created_at), '[]'::jsonb)
      from public.project_assets x
      left join public.project_files f on f.id = x.file_id left join public.tracks t on t.id = x.track_id
      left join public.packs k on k.id = x.pack_id left join public.albums al on al.id = x.album_id
      left join public.video_captures vc on vc.id = x.montage_id
      left join public.sfx_library sx on sx.id = x.sfx_id
      left join public.project_moodboard_pins pin on pin.asset_id = x.id and pin.project_id = x.project_id
      where x.project_id = p_project_id and (x.retired_at is null or v_retired)),
    'moodboard', (select coalesce(jsonb_agg(p.asset_id order by p.position, p.created_at), '[]'::jsonb)
      from public.project_moodboard_pins p join public.project_assets x on x.id = p.asset_id
      where p.project_id = p_project_id and (x.retired_at is null or v_retired)),
    'packs', (select coalesce(jsonb_agg(jsonb_build_object('packId', s.pack_id, 'title', k.title, 'illustration', k.illustration, 'mode', s.mode,
        'priceEurCents', k.price_eur_cents, 'subscriberCredits', k.subscriber_credits, 'mine', s.shared_by = auth.uid(),
        'sharedByName', public.person_name(s.shared_by)) order by s.created_at), '[]'::jsonb)
      from public.project_shared_packs s join public.packs k on k.id = s.pack_id where s.project_id = p_project_id),
    'albums', (select coalesce(jsonb_agg(jsonb_build_object('albumId', a.id, 'title', a.title, 'illustration', a.illustration, 'buyable', a.buyable)), '[]'::jsonb)
      from public.project_albums pa join public.albums a on a.id = pa.album_id where pa.project_id = p_project_id),
    'openAnnotations', (select count(*) from public.project_annotations where project_id = p_project_id and resolved_at is null and parent_id is null
      and (not private or author_id = auth.uid())),
    'autoSnapshot', (select auto_snapshot from public.projects where id = p_project_id)
  );
end;
$$;

-- list_my_track_project_notes (repris de 20261217030000_display_names.sql) : seules les notes de tête, pas leurs réponses.
create or replace function public.list_my_track_project_notes(p_track_id text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_me uuid := auth.uid(); v_composer uuid := public.current_composer_id();
begin
  if v_me is null or v_composer is null then return case when p_track_id is null then '{}'::jsonb else '[]'::jsonb end; end if;
  if p_track_id is null then
    return (select coalesce(jsonb_object_agg(track_id, jsonb_build_object('total', total, 'open', open_n)), '{}'::jsonb) from (
      select x.track_id, count(*) as total, count(*) filter (where a.resolved_at is null) as open_n
        from public.project_annotations a
        join public.project_assets x on a.target_type = 'asset' and x.id::text = a.target_id and x.kind = 'track'
        join public.tracks t on t.id = x.track_id and t.owner_id = v_composer
       where a.parent_id is null and public.project_role(a.project_id, v_me) is not null and public.project_track_notes_open(a.project_id)
         and (not a.private or a.author_id = v_me)
       group by x.track_id) s);
  end if;
  if not exists (select 1 from public.tracks t where t.id = p_track_id and t.owner_id = v_composer) then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'projectId', a.project_id, 'projectTitle', p.title, 'assetId', x.id,
      'atSeconds', a.at_seconds, 'atPart', a.at_part, 'state', a.state, 'body', a.body, 'resolved', a.resolved_at is not null, 'createdAt', a.created_at,
      'authorName', public.person_name(a.author_id), 'authorKind', public.person_kind(a.author_id), 'mine', a.author_id = v_me, 'private', a.private,
      'addresseeName', public.person_name(a.addressee_id))
      order by p.title, a.created_at desc), '[]'::jsonb)
    from public.project_annotations a
    join public.project_assets x on a.target_type = 'asset' and x.id::text = a.target_id and x.kind = 'track' and x.track_id = p_track_id
    join public.projects p on p.id = a.project_id
   where a.parent_id is null and public.project_role(a.project_id, v_me) is not null and public.project_track_notes_open(a.project_id)
     and (not a.private or a.author_id = v_me));
end;
$$;
