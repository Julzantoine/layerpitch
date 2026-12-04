-- LayerPitch — menus à recherche + dossiers + tri (03/12).
--
-- « Plus récents d'abord » veut dire DERNIÈRE MODIFICATION. updated_at ne convient pas : chaque enregistrement du Backstage
-- réécrit tous les éléments. modified_at ne bouge que si le contenu change vraiment : à la fin de la transaction (donc après les
-- tables liées), on compare une empreinte de la ligne et de ses lignes liées à la précédente. Ranger dans un dossier ou changer
-- l'ordre n'est pas une modification. Valeur de départ : la date de création.
-- Admin seulement jusqu'au feu vert :
--   select public.set_feature_released('universal_menus', true);
insert into public.feature_flags (key, description) values
  ('universal_menus', 'Menus à recherche, dossiers et tri (03/12) — admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;

create or replace function public.content_fingerprint(p_table text, p_row jsonb)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_id text := p_row->>'id';
  v_kids jsonb := '[]'::jsonb;
begin
  if p_table = 'tracks' then
    select jsonb_build_array(
      (select jsonb_agg(to_jsonb(s) - 'created_at' order by s.id) from public.segment_slots s where s.track_id = v_id),
      (select jsonb_agg(to_jsonb(t) - 'id' order by t.from_slot_id, t.position, t.target_slot_id)
         from public.segment_slot_transitions t join public.segment_slots s on s.id = t.from_slot_id where s.track_id = v_id),
      (select jsonb_agg(to_jsonb(x) order by x.position, x.sfx_id) from public.track_sfx x where x.track_id = v_id)) into v_kids;
  elsif p_table = 'packs' then
    select jsonb_build_array(
      (select jsonb_agg(to_jsonb(x) order by x.position, x.track_id) from public.pack_tracks x where x.pack_id = v_id),
      (select jsonb_agg(to_jsonb(x) order by x.position, x.sfx_id) from public.pack_sfx x where x.pack_id = v_id)) into v_kids;
  elsif p_table = 'collections' then
    select jsonb_agg(to_jsonb(x) order by x.position, x.pack_id) into v_kids from public.collection_packs x where x.collection_id = v_id;
  elsif p_table = 'ad_reels' then
    select jsonb_agg(to_jsonb(x) order by x.position, x.track_id) into v_kids from public.ad_reel_tracks x where x.ad_reel_id = v_id;
  end if;
  return md5((p_row - array['created_at', 'updated_at', 'modified_at', 'content_hash', 'position', 'folder_id'])::text || coalesce(v_kids::text, ''));
end $$;
revoke all on function public.content_fingerprint(text, jsonb) from public, anon, authenticated;

create or replace function public.touch_modified_at()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
  v_hash text;
begin
  -- Ligne relue en fin de transaction (NEW est l'état d'avant les écritures suivantes).
  execute format('select to_jsonb(t) from public.%I t where t.id = $1', tg_table_name) into v_row using new.id;
  if v_row is null then return null; end if;
  v_hash := public.content_fingerprint(tg_table_name, v_row);
  if v_row->>'content_hash' is distinct from v_hash then
    execute format('update public.%I set content_hash = $1, modified_at = now() where id = $2', tg_table_name) using v_hash, new.id;
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['ad_reels', 'tracks', 'sfx_library', 'packs', 'collections', 'composer_videos', 'video_captures'] loop
    execute format('alter table public.%I add column if not exists modified_at timestamptz', t);
    execute format('alter table public.%I add column if not exists content_hash text', t);
    execute format('update public.%I r set content_hash = public.content_fingerprint(%L, to_jsonb(r)), modified_at = r.created_at', t, t);
    execute format('alter table public.%I alter column modified_at set default now()', t);
    execute format('drop trigger if exists touch_modified_at on public.%I', t);
    execute format('create constraint trigger touch_modified_at after insert or update on public.%I deferrable initially deferred for each row execute function public.touch_modified_at()', t);
  end loop;
end $$;

-- Dates de dernière modification du compte connecté : { "track:<id>": "...", ... }.
create or replace function public.my_content_dates()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(k, m), '{}'::jsonb) from (
    select 'adreel:' || id::text as k, modified_at as m from public.ad_reels where owner_id = public.current_composer_id()
    union all select 'track:' || id::text, modified_at from public.tracks where owner_id = public.current_composer_id()
    union all select 'sfx:' || id::text, modified_at from public.sfx_library where owner_id = public.current_composer_id()
    union all select 'pack:' || id::text, modified_at from public.packs where owner_id = public.current_composer_id()
    union all select 'collection:' || id::text, modified_at from public.collections where owner_id = public.current_composer_id()
    union all select 'video:' || id::text, modified_at from public.composer_videos where owner_id = public.current_composer_id()
    union all select 'montage:' || id::text, modified_at from public.video_captures where owner_id = public.current_composer_id()
  ) d;
$$;
revoke all on function public.my_content_dates() from public, anon;
grant execute on function public.my_content_dates() to authenticated;
