-- Import par assistant : autorisations cochées sur chaque jeton, et lecture du catalogue (28/12, décision de Jules-Antoine :
-- un seul jeton, qui pourra à terme porter toutes les autorisations d'un coup). 'import' = déposer des fichiers (seul droit
-- jusqu'ici, gardé par les jetons existants) ; 'read' = lire le catalogue, sans rien pouvoir modifier.
alter table public.assistant_tokens add column if not exists scopes text[] not null default '{import}';
alter table public.assistant_tokens drop constraint if exists assistant_tokens_scopes_check;
alter table public.assistant_tokens add constraint assistant_tokens_scopes_check
  check (cardinality(scopes) >= 1 and scopes <@ array['import', 'read']::text[]);

drop function if exists public.create_assistant_token(text, int);
create or replace function public.create_assistant_token(p_label text, p_days int default 90, p_scopes text[] default '{import}')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_composer uuid := public.current_composer_id();
  v_limits jsonb := public.assistant_limits();
  v_token text;
  v_id uuid;
  v_expires timestamptz;
  v_scopes text[];
begin
  if auth.uid() is null or v_composer is null then raise exception 'assistant:no_session'; end if;
  if not public.feature_released('assistant_import', auth.uid()) then raise exception 'assistant:not_released'; end if;
  if p_days is null or p_days < 1 or p_days > (v_limits->>'token_days_max')::int then raise exception 'assistant:bad_duration'; end if;
  select array_agg(distinct s order by s) into v_scopes from unnest(coalesce(p_scopes, '{}'::text[])) s;
  if v_scopes is null or not v_scopes <@ array['import', 'read']::text[] then raise exception 'assistant:bad_scopes'; end if;
  if (select count(*) from public.assistant_tokens
       where composer_id = v_composer and revoked_at is null and expires_at > now()) >= (v_limits->>'max_active_tokens')::int then
    raise exception 'assistant:too_many_tokens';
  end if;
  v_token := 'lpa_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_expires := now() + (p_days || ' days')::interval;
  insert into public.assistant_tokens (composer_id, label, token_prefix, token_hash, expires_at, scopes)
  values (v_composer, left(btrim(coalesce(p_label, '')), 60), left(v_token, 12), encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_expires, v_scopes)
  returning id into v_id;
  insert into public.assistant_audit_log (composer_id, token_id, action, detail) values (v_composer, v_id, 'token_created', jsonb_build_object('days', p_days, 'scopes', v_scopes));
  return jsonb_build_object('id', v_id, 'token', v_token, 'prefix', left(v_token, 12), 'expires_at', v_expires, 'scopes', v_scopes);
end;
$$;
revoke all on function public.create_assistant_token(text, int, text[]) from public, anon;
grant execute on function public.create_assistant_token(text, int, text[]) to authenticated;

create or replace function public.list_my_assistant_tokens()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'label', t.label, 'prefix', t.token_prefix, 'created_at', t.created_at,
    'expires_at', t.expires_at, 'last_used_at', t.last_used_at, 'revoked_at', t.revoked_at, 'scopes', t.scopes
  ) order by t.created_at desc), '[]'::jsonb)
  from public.assistant_tokens t where t.composer_id = public.current_composer_id();
$$;

create or replace function public.assistant_resolve_token(p_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare t public.assistant_tokens%rowtype; v_profile uuid;
begin
  select * into t from public.assistant_tokens where token_hash = p_hash;
  if not found or t.revoked_at is not null or t.expires_at <= now() then return null; end if;
  select cp.profile_id into v_profile from public.composer_profiles cp where cp.id = t.composer_id;
  if v_profile is null or not public.feature_released('assistant_import', v_profile) then return null; end if;
  if t.last_used_at is null or t.last_used_at < now() - interval '1 minute' then
    update public.assistant_tokens set last_used_at = now() where id = t.id;
  end if;
  return jsonb_build_object('token_id', t.id, 'composer_id', t.composer_id, 'scope', t.scope, 'scopes', t.scopes);
end;
$$;

-- Le catalogue d'UN compte, pour la porte seulement. Liste fermée de champs : ni e-mail, ni contact, ni témoignage, ni texte de bio,
-- ni chemin ou adresse de fichier, ni mot de passe de page. Rien n'est modifié.
create or replace function public.assistant_read_catalog(p_composer uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'tracks', coalesce((select jsonb_agg(x.j) from (
      select jsonb_build_object('id', t.id, 'title', t.title, 'description', t.description, 'mode', t.mode, 'bpm', t.bpm,
        'duration', t.duration, 'tags', t.tags, 'folder', f.label) as j
      from public.tracks t left join public.track_folders f on f.id = t.folder_id and f.owner_id = t.owner_id
      where t.owner_id = p_composer and t.retired_at is null order by t.title limit 1000) x), '[]'::jsonb),
    'adreels', coalesce((select jsonb_agg(x.j) from (
      select jsonb_build_object('id', a.id, 'name', a.label, 'lang', a.lang,
        'blocks', coalesce((select jsonb_agg(b->>'type') from jsonb_array_elements(case when jsonb_typeof(a.blocks) = 'array' then a.blocks else '[]'::jsonb end) b), '[]'::jsonb),
        'track_ids', coalesce((select jsonb_agg(at.track_id order by at.position) from public.ad_reel_tracks at where at.ad_reel_id = a.id and at.owner_id = a.owner_id), '[]'::jsonb)) as j
      from public.ad_reels a where a.owner_id = p_composer order by a.label limit 200) x), '[]'::jsonb),
    'packs', coalesce((select jsonb_agg(x.j) from (
      select jsonb_build_object('id', p.id, 'title', p.title, 'tags', p.tags) as j
      from public.packs p where p.owner_id = p_composer order by p.title limit 200) x), '[]'::jsonb));
$$;
revoke all on function public.assistant_read_catalog(uuid) from public, anon, authenticated;
grant execute on function public.assistant_read_catalog(uuid) to service_role;
