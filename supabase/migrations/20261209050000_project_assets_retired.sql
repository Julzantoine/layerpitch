-- LayerPitch — Un morceau ou un pack supprimé laisse une trace « Retiré par le compositeur » dans les Projets (audit robustesse, lot 2, I5, 9/12).
--
-- Avant : project_assets.track_id / pack_id étaient « on delete cascade ». Le compositeur supprimait un morceau que le studio avait rangé dans la
-- réserve de son Projet : l'objet disparaissait du Projet, avec ses notes et ses épingles, sans que personne soit prévenu.
-- Maintenant : juste avant la suppression du morceau (ou du pack), chaque objet du Projet qui le désigne est converti SUR PLACE en objet « note »
-- marqué retiré (retired_at, retired_kind = 'track' ou 'pack'), avec le titre qu'il avait. Même identifiant : les notes, épingles, sections et
-- commentaires qui le désignent restent en place. Plus rien ne le désigne côté morceau (track_id / pack_id vides) : la suppression se fait comme avant,
-- sans rien d'écoutable ni de public (un objet « note » n'est ni lu, ni proposé sur la carte, ni publiable en vitrine).
--   * Réservé à l'admin LayerPitch jusqu'au feu vert 'project_retired_trace' : tant qu'il est fermé, les objets retirés restent cachés (comme
--     avant, l'objet « disparaît » pour les autres comptes) et get_project_content ne les renvoie pas.
--   * Un membre du Projet peut supprimer la trace (delete_project_asset, comme n'importe quel objet).
--   * Albums, montages vidéo et fichiers : inchangés (leur suppression garde son comportement).
-- Et my_catalog_item_projects(kind, id) : combien de Projets contiennent ce morceau / ce pack (question avant suppression, Backstage).

alter table public.project_assets
  add column if not exists retired_at timestamptz,
  add column if not exists retired_kind text check (retired_kind in ('track', 'pack'));

insert into public.feature_flags (key, description) values
  ('project_retired_trace', 'Trace « Retiré par le compositeur » dans les Projets quand un morceau ou un pack est supprimé (9/12) — get_project_content.')
on conflict (key) do nothing;

create or replace function public.retire_project_assets_of_track()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.project_assets a
     set retired_kind = 'track', retired_at = now(), kind = 'note', track_id = null,
         title = coalesce(nullif(a.title, ''), old.title, ''), updated_at = now()
   where a.track_id = old.id and a.kind = 'track';
  return old;
end;
$$;
revoke execute on function public.retire_project_assets_of_track() from public, anon, authenticated;
drop trigger if exists retire_project_assets_before_track_delete on public.tracks;
create trigger retire_project_assets_before_track_delete before delete on public.tracks
  for each row execute function public.retire_project_assets_of_track();

create or replace function public.retire_project_assets_of_pack()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.project_assets a
     set retired_kind = 'pack', retired_at = now(), kind = 'note', pack_id = null,
         title = coalesce(nullif(a.title, ''), old.title, ''), updated_at = now()
   where a.pack_id = old.id and a.kind = 'pack';
  return old;
end;
$$;
revoke execute on function public.retire_project_assets_of_pack() from public, anon, authenticated;
drop trigger if exists retire_project_assets_before_pack_delete on public.packs;
create trigger retire_project_assets_before_pack_delete before delete on public.packs
  for each row execute function public.retire_project_assets_of_pack();

-- Contenu d'un Projet : même fonction que 20261119010000, plus retiredAt / retiredKind, et les objets retirés ne sont montrés que si le feu vert est
-- ouvert pour ce compte (aussi dans la liste des épingles du Moodboard).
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
        'retiredAt', x.retired_at, 'retiredKind', x.retired_kind,
        'createdAt', x.created_at, 'authorEmail', (select u.email from auth.users u where u.id = x.created_by),
        'pinned', pin.asset_id is not null, 'starred', coalesce(pin.starred, false),
        'notes', (select count(*) from public.project_annotations a where a.target_type = 'asset' and a.target_id = x.id::text
          and (not a.private or a.author_id = auth.uid())))
        order by x.created_at), '[]'::jsonb)
      from public.project_assets x
      left join public.project_files f on f.id = x.file_id left join public.tracks t on t.id = x.track_id
      left join public.packs k on k.id = x.pack_id left join public.albums al on al.id = x.album_id
      left join public.video_captures vc on vc.id = x.montage_id
      left join public.project_moodboard_pins pin on pin.asset_id = x.id and pin.project_id = x.project_id
      where x.project_id = p_project_id and (x.retired_at is null or v_retired)),
    'moodboard', (select coalesce(jsonb_agg(p.asset_id order by p.position, p.created_at), '[]'::jsonb)
      from public.project_moodboard_pins p join public.project_assets x on x.id = p.asset_id
      where p.project_id = p_project_id and (x.retired_at is null or v_retired)),
    'packs', (select coalesce(jsonb_agg(jsonb_build_object('packId', s.pack_id, 'title', k.title, 'illustration', k.illustration, 'mode', s.mode,
        'priceEurCents', k.price_eur_cents, 'subscriberCredits', k.subscriber_credits, 'mine', s.shared_by = auth.uid(),
        'sharedByEmail', (select u.email from auth.users u where u.id = s.shared_by)) order by s.created_at), '[]'::jsonb)
      from public.project_shared_packs s join public.packs k on k.id = s.pack_id where s.project_id = p_project_id),
    'albums', (select coalesce(jsonb_agg(jsonb_build_object('albumId', a.id, 'title', a.title, 'illustration', a.illustration, 'buyable', a.buyable)), '[]'::jsonb)
      from public.project_albums pa join public.albums a on a.id = pa.album_id where pa.project_id = p_project_id),
    'openAnnotations', (select count(*) from public.project_annotations where project_id = p_project_id and resolved_at is null
      and (not private or author_id = auth.uid())),
    'autoSnapshot', (select auto_snapshot from public.projects where id = p_project_id)
  );
end;
$$;

-- Combien de Projets contiennent ce morceau / ce pack (le compositeur propriétaire seulement ; 0 pour tout autre cas). Sert à la question avant
-- suppression du Backstage.
create or replace function public.my_catalog_item_projects(p_kind text, p_id text)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_owner uuid := public.current_composer_id();
begin
  if v_owner is null or p_id is null then return 0; end if;
  if p_kind = 'track' then
    if not exists (select 1 from public.tracks where id = p_id and owner_id = v_owner) then return 0; end if;
    return (select count(distinct project_id)::int from public.project_assets where track_id = p_id and retired_at is null);
  elsif p_kind = 'pack' then
    if not exists (select 1 from public.packs where id = p_id and owner_id = v_owner) then return 0; end if;
    return (select count(distinct project_id)::int from public.project_assets where pack_id = p_id and retired_at is null);
  end if;
  return 0;
end;
$$;
revoke execute on function public.my_catalog_item_projects(text, text) from public, anon;
grant execute on function public.my_catalog_item_projects(text, text) to authenticated;
