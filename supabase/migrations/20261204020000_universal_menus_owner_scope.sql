-- LayerPitch — correctif de 20261204010000 : ad_reels a pour clé (owner_id, id), plusieurs comptes ont un AdReel « main ».
-- La date de modification et son empreinte se calculent désormais par compte ; empreintes recalculées, dates remises au départ.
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
    select jsonb_agg(to_jsonb(x) order by x.position, x.track_id) into v_kids from public.ad_reel_tracks x
     where x.ad_reel_id = v_id and x.owner_id = (p_row->>'owner_id')::uuid;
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
  -- L'identifiant seul ne suffit pas : chaque compte a son AdReel « main ». Ligne relue en fin de transaction (NEW est l'état d'avant les écritures suivantes).
  execute format('select to_jsonb(t) from public.%I t where t.id = $1 and t.owner_id = $2', tg_table_name) into v_row using new.id, new.owner_id;
  if v_row is null then return null; end if;
  v_hash := public.content_fingerprint(tg_table_name, v_row);
  if v_row->>'content_hash' is distinct from v_hash then
    execute format('update public.%I set content_hash = $1, modified_at = now() where id = $2 and owner_id = $3', tg_table_name) using v_hash, new.id, new.owner_id;
  end if;
  return null;
end $$;

update public.ad_reels r set content_hash = public.content_fingerprint('ad_reels', to_jsonb(r)), modified_at = r.created_at;
