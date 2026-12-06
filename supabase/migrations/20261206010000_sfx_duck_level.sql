-- Intensité du ducking par Sfx (06/12) : niveau auquel le morceau est ramené quand ce Sfx joue (1 = aucune baisse).
-- Vide = la valeur d'avant (0,7, soit 30 % de baisse) : aucun Sfx existant ne change. Bornes 0,1 -> 1.
alter table public.sfx_library add column if not exists duck_level numeric;
alter table public.sfx_library drop constraint if exists sfx_library_duck_level_range;
alter table public.sfx_library add constraint sfx_library_duck_level_range check (duck_level is null or (duck_level >= 0.1 and duck_level <= 1));

create or replace function public.upsert_sfx(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sfx_id text := payload->>'id';
  v_owner_id uuid := public.current_composer_id();
  v_existing_owner uuid;
begin
  if v_owner_id is null then
    raise exception 'Non autorisé : aucun profil compositeur associé à ce compte';
  end if;
  if v_sfx_id is null or v_sfx_id = '' then raise exception 'payload.id manquant'; end if;

  select owner_id into v_existing_owner from public.sfx_library where id = v_sfx_id;
  if v_existing_owner is not null and v_existing_owner <> v_owner_id then
    raise exception 'Non autorisé : ce Sfx appartient à un autre compositeur';
  end if;
  perform public.assert_refs_owned('sfx_folders', array_remove(array[nullif(payload->>'folderId', '')], null), v_owner_id, 'dossier');

  insert into public.sfx_library (id, owner_id, folder_id, title, description_fr, description_en, tag,
    rr_mode, duck_main_track, duck_level, base, alternatives, spatial, updated_at)
  values (
    v_sfx_id, v_owner_id, nullif(payload->>'folderId',''), coalesce(payload->>'title',''),
    coalesce(payload->>'descriptionFr',''), coalesce(payload->>'descriptionEn',''), coalesce(payload->>'tag',''),
    payload->>'rrMode', coalesce((payload->>'duckMainTrack')::boolean,false),
    nullif(payload->>'duckLevel','')::numeric,
    coalesce(payload->>'base',''), coalesce(payload->'alternatives','[]'::jsonb),
    nullif(payload->'spatial', 'null'::jsonb), now()
  )
  on conflict (id) do update set
    folder_id = excluded.folder_id, title = excluded.title, description_fr = excluded.description_fr,
    description_en = excluded.description_en, tag = excluded.tag, rr_mode = excluded.rr_mode,
    duck_main_track = excluded.duck_main_track, duck_level = excluded.duck_level, base = excluded.base, alternatives = excluded.alternatives,
    spatial = excluded.spatial, updated_at = now();

  return jsonb_build_object('ok', true, 'id', v_sfx_id);
end;
$$;
