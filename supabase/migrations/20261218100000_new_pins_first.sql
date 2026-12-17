-- Règle générale : un nouvel ajout se place en tête de liste (sous le bouton « ajouter »), pas en fin.
-- Ici : les épingles du Moodboard (général et par section). Position = plus petite - 1 (comme les tâches).
create or replace function public.pin_project_asset(p_asset_id uuid, p_pinned boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare r record;
begin
  select * into r from public.project_assets where id = p_asset_id;
  if not found then raise exception 'Objet introuvable'; end if;
  perform public.assert_project_role(r.project_id);
  if p_pinned then
    insert into public.project_moodboard_pins (project_id, asset_id, position, pinned_by)
    values (r.project_id, r.id, coalesce((select min(position) - 1 from public.project_moodboard_pins where project_id = r.project_id), 0), auth.uid())
    on conflict (project_id, asset_id) do nothing;
  else
    delete from public.project_moodboard_pins where project_id = r.project_id and asset_id = r.id;
  end if;
  update public.projects set updated_at = now() where id = r.project_id;
end;
$$;

create or replace function public.pin_asset_in_section(p_section_id uuid, p_asset_id uuid, p_pinned boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare r public.project_sections := public.project_section_row(p_section_id);
begin
  perform public.assert_project_sections_access(r.project_id);
  if not exists (select 1 from public.project_assets where id = p_asset_id and project_id = r.project_id) then raise exception 'Objet introuvable'; end if;
  if p_pinned then
    insert into public.project_section_assets (section_id, asset_id, added_by) values (p_section_id, p_asset_id, auth.uid()) on conflict do nothing;
    insert into public.project_section_pins (section_id, asset_id, position, pinned_by)
      values (p_section_id, p_asset_id, coalesce((select min(position) - 1 from public.project_section_pins where section_id = p_section_id), 0), auth.uid()) on conflict do nothing;
  else
    delete from public.project_section_pins where section_id = p_section_id and asset_id = p_asset_id;
  end if;
end;
$$;
grant execute on function public.pin_asset_in_section(uuid, uuid, boolean) to authenticated;

-- Nouveau dossier : en tête de sa fratrie.
create or replace function public.create_project_section(p_project_id uuid, p_title text, p_parent_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_id uuid; v_title text := btrim(coalesce(p_title, '')); v_pos integer;
begin
  perform public.assert_project_sections_access(p_project_id);
  if length(v_title) = 0 or length(v_title) > 120 then raise exception 'Le nom d''une section fait de 1 à 120 caractères'; end if;
  if (select count(*) from public.project_sections where project_id = p_project_id) >= 300 then raise exception 'Trois cents sections au plus par Projet'; end if;
  if p_parent_id is not null and not exists (select 1 from public.project_sections where id = p_parent_id and project_id = p_project_id) then raise exception 'Section parente introuvable'; end if;
  select coalesce(min(position) - 1, 0) into v_pos from public.project_sections where project_id = p_project_id and parent_id is not distinct from p_parent_id;
  insert into public.project_sections (project_id, parent_id, title, position, created_by) values (p_project_id, p_parent_id, v_title, v_pos, auth.uid()) returning id into v_id;
  perform public.log_project_activity(p_project_id, 'section_created', jsonb_build_object('title', v_title));
  return jsonb_build_object('id', v_id);
end;
$$;
grant execute on function public.create_project_section(uuid, text, uuid) to authenticated;

-- Playlists du fan : la dernière créée en premier ; un morceau ajouté arrive en tête de playlist.
create or replace function public.get_my_playlists()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Non autorisé : connexion requise'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'createdAt', p.created_at, 'updatedAt', p.updated_at,
      'items', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', i.id, 'albumId', i.album_id, 'trackId', i.track_id, 'versionId', i.version_id, 'addedAt', i.added_at
        ) order by i.position, i.added_at), '[]'::jsonb)
        from public.playlist_items i
        where i.playlist_id = p.id and public.owns_album(i.album_id) and public.album_track_visible_to_me(i.album_id, i.track_id)
      )
    ) order by p.created_at desc), '[]'::jsonb)
    from public.playlists p where p.buyer_id = auth.uid()
  );
end;
$$;

create or replace function public.add_to_my_playlist(p_playlist_id uuid, p_album_id text, p_track_id text, p_version_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v_id uuid;
begin
  perform public.check_my_playlist(p_playlist_id);
  if not public.owns_album(p_album_id) then raise exception 'Non autorisé : tu ne possèdes pas cet album'; end if;
  if not public.album_track_visible_to_me(p_album_id, p_track_id) then raise exception 'Ce morceau ne fait pas partie de cet album'; end if;
  if p_version_id is null then
    if not exists (select 1 from public.album_tracks where album_id = p_album_id and track_id = p_track_id
                   and default_settings->>'kind' = 'layerpitch-take') then
      raise exception 'Ce morceau n''a pas de version du compositeur';
    end if;
  elsif not exists (select 1 from public.album_track_versions where id = p_version_id and buyer_id = auth.uid()
                    and album_id = p_album_id and track_id = p_track_id) then
    raise exception 'Version introuvable';
  end if;
  if (select count(*) from public.playlist_items where playlist_id = p_playlist_id) >= 500 then
    raise exception 'Playlist pleine (500 morceaux au maximum)';
  end if;
  insert into public.playlist_items (playlist_id, position, album_id, track_id, version_id)
  values (p_playlist_id, coalesce((select min(position) - 1 from public.playlist_items where playlist_id = p_playlist_id), 0),
          p_album_id, p_track_id, p_version_id)
  returning id into v_id;
  update public.playlists set updated_at = now() where id = p_playlist_id;
  return v_id;
end;
$$;
