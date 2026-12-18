-- Lot 7 bis (retours Kou de Maître, 18/12) : à chaque dépôt audio on demande « des Sfx / des musiques / des références ».
-- La réponse est notée sur l'objet (colonne « usage »), sans nouveau genre : vide = l'ancien comportement (onglet Musique).
-- Les AIFF sont acceptés en plus (pack de Sfx achetés). Rien n'est supprimé ni déplacé pour les Projets existants.

alter table public.project_assets add column if not exists usage text;
alter table public.project_assets drop constraint if exists project_assets_usage_check;
alter table public.project_assets add constraint project_assets_usage_check
  check (usage is null or (usage in ('sfx', 'music', 'reference') and kind = 'audio'));

-- Même fonction que 20260928170000, plus AIFF.
create or replace function public.project_file_rule(p_ext text)
returns table (mime text, max_bytes bigint)
language sql
immutable
as $$
  select m, mb::bigint * 1024 * 1024 from (values
    ('jpg', 'image/jpeg', 20), ('jpeg', 'image/jpeg', 20), ('png', 'image/png', 20), ('webp', 'image/webp', 20), ('gif', 'image/gif', 20),
    ('ogg', 'audio/ogg', 150), ('mp3', 'audio/mpeg', 150), ('wav', 'audio/wav', 300), ('m4a', 'audio/mp4', 150), ('flac', 'audio/flac', 300),
    ('aif', 'audio/aiff', 300), ('aiff', 'audio/aiff', 300),
    ('mp4', 'video/mp4', 2048), ('webm', 'video/webm', 2048), ('mov', 'video/quicktime', 2048), ('pdf', 'application/pdf', 30)
  ) t(e, m, mb) where e = lower(p_ext);
$$;

-- Les usages du Projet : { identifiant d'objet : usage }, pour les objets audio qui en ont un.
create or replace function public.project_assets_usage(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_project_role(p_project_id);
  return coalesce((select jsonb_object_agg(id::text, usage) from public.project_assets
    where project_id = p_project_id and usage is not null and retired_at is null), '{}'::jsonb);
end;
$$;
grant execute on function public.project_assets_usage(uuid) to authenticated;

-- Range des fichiers audio dans « Sfx », « musique » ou « référence » (null = comme avant). Un membre du Projet, comme pour épingler.
create or replace function public.set_assets_usage(p_project_id uuid, p_asset_ids uuid[], p_usage text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare v_n integer;
begin
  perform public.assert_project_role(p_project_id);
  if p_usage is not null and p_usage not in ('sfx', 'music', 'reference') then raise exception 'Usage inconnu'; end if;
  if coalesce(array_length(p_asset_ids, 1), 0) > 500 then raise exception 'Cinq cents fichiers au plus à la fois'; end if;
  update public.project_assets set usage = p_usage, updated_at = now()
   where project_id = p_project_id and id = any (p_asset_ids) and kind = 'audio';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
grant execute on function public.set_assets_usage(uuid, uuid[], text) to authenticated;
