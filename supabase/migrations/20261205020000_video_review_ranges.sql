-- Relecture client : un commentaire peut viser un passage (début → fin), pas seulement un instant.
-- t_end est facultatif : les commentaires existants restent des instants, et une page qui ne l'envoie pas continue de fonctionner.

alter table public.video_review_comments add column t_end numeric check (t_end is null or (t_end > t and t_end <= 86400));

-- L'ancienne signature (sans fin) doit disparaître, sinon les deux fonctions se disputeraient les mêmes appels.
drop function public.add_video_review_comment(text, text, text, numeric, text, text, uuid);

create or replace function public.add_video_review_comment(p_slug text, p_secret text, p_version_key text, p_t numeric, p_author text, p_body text, p_parent_id uuid default null, p_t_end numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cap text := public.video_review_capture(p_slug, p_secret);
  v_author text := left(btrim(coalesce(p_author, '')), 40);
  v_body text := left(btrim(coalesce(p_body, '')), 2000);
  v_t numeric := coalesce(p_t, 0);
  v_end numeric := p_t_end;
  v_parent public.video_review_comments;
  v_id uuid;
begin
  if v_cap is null then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
  if v_author = '' then raise exception 'prénom manquant'; end if;
  if v_body = '' then raise exception 'commentaire vide'; end if;
  if v_t < 0 or v_t > 86400 then raise exception 'instant invalide'; end if;
  if p_parent_id is not null then
    select * into v_parent from public.video_review_comments where id = p_parent_id and capture_id = v_cap and parent_id is null;
    if not found then raise exception 'commentaire introuvable'; end if;
    p_version_key := v_parent.version_key; v_t := v_parent.t; v_end := v_parent.t_end;
  end if;
  if v_end is not null and (v_end <= v_t or v_end > 86400) then raise exception 'instant invalide'; end if;
  if p_version_key is null or not (p_version_key = 'original'
     or exists (select 1 from public.video_capture_versions ver where ver.id = p_version_key and ver.capture_id = v_cap and ver.review_status <> 'draft')) then
    raise exception 'version introuvable';
  end if;
  -- Quotas : 30 commentaires de client toutes les 10 minutes et 500 au total par montage.
  if (select count(*) from public.video_review_comments where capture_id = v_cap and not from_owner and created_at > now() - interval '10 minutes') >= 30
     or (select count(*) from public.video_review_comments where capture_id = v_cap) >= 500 then
    raise exception 'trop de commentaires';
  end if;
  insert into public.video_review_comments (capture_id, version_key, parent_id, t, t_end, author, from_owner, body)
  values (v_cap, p_version_key, p_parent_id, v_t, v_end, v_author, false, v_body) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

revoke all on function public.add_video_review_comment(text, text, text, numeric, text, text, uuid, numeric) from public;
grant execute on function public.add_video_review_comment(text, text, text, numeric, text, text, uuid, numeric) to anon, authenticated;

create or replace function public.get_video_review(p_slug text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cap text := public.video_review_capture(p_slug, p_secret);
  v_capture public.video_captures; v_versions jsonb; v_comments jsonb; v_base text;
begin
  if v_cap is null then return null; end if;
  select * into v_capture from public.video_captures where id = v_cap;
  select base || file into v_base from public.composer_videos where id = v_capture.base_video_id;
  select coalesce(jsonb_agg(x.item order by x.ord, x.created_at), '[]'::jsonb) into v_versions
  from (
    select 0 as ord, v_capture.created_at as created_at,
      jsonb_build_object('key', 'original', 'title', null, 'n', 1, 'seq', sel.seq, 'revisions', public.video_review_revisions_json(v_cap, 'original'),
        'url', cv.base || cv.file, 'kind', case when cv.kind = 'capture_audio' then 'audio' else 'video' end,
        'cues', coalesce(sel.cues, '[]'::jsonb), 'status', null, 'statusBy', null) as item
    from (
      select coalesce(r.video_id, v_capture.last_export_video_id) as vid, coalesce(r.cues, v_capture.last_export_cues) as cues, r.seq
      from (select 1) d left join lateral (select * from public.video_review_revisions where capture_id = v_cap and version_key = 'original' order by seq desc limit 1) r on true
    ) sel join public.composer_videos cv on cv.id = sel.vid
    union all
    select 1, ver.created_at,
      jsonb_build_object('key', ver.id, 'title', ver.title, 'n', ver.n, 'seq', sel.seq, 'revisions', public.video_review_revisions_json(v_cap, ver.id),
        'url', cv.base || cv.file, 'kind', case when cv.kind = 'capture_audio' then 'audio' else 'video' end,
        'cues', coalesce(sel.cues, '[]'::jsonb), 'status', ver.review_status, 'statusBy', ver.review_status_by)
    from (select vv.*, 1 + row_number() over (order by vv.created_at, vv.id) as n from public.video_capture_versions vv where vv.capture_id = v_cap) ver
    cross join lateral (
      select coalesce(r.video_id, ver.last_export_video_id) as vid, coalesce(r.cues, ver.last_export_cues) as cues, r.seq
      from (select 1) d left join lateral (select * from public.video_review_revisions where capture_id = v_cap and version_key = ver.id order by seq desc limit 1) r on true
    ) sel
    join public.composer_videos cv on cv.id = sel.vid
    where ver.review_status <> 'draft'
  ) x;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'versionKey', c.version_key, 'parentId', c.parent_id, 't', c.t, 'tEnd', c.t_end, 'author', c.author,
    'fromOwner', c.from_owner, 'body', c.body, 'resolved', c.resolved, 'createdAt', c.created_at
  ) order by c.created_at), '[]'::jsonb) into v_comments
  from public.video_review_comments c
  where c.capture_id = v_cap
    and (c.version_key = 'original' or exists (select 1 from public.video_capture_versions ver where ver.id = c.version_key and ver.capture_id = v_cap and ver.review_status <> 'draft'));
  return jsonb_build_object('title', v_capture.title, 'baseUrl', v_base, 'versions', v_versions, 'comments', v_comments);
end;
$$;

create or replace function public.list_video_review_comments(p_capture_id text, p_studio boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_c uuid := public.video_actor_composer(p_studio); v_s uuid := public.video_actor_studio(p_studio); v_cap record; v_result jsonb;
begin
  if (v_c is null and v_s is null) or not public.video_can_version(p_studio) then return '[]'::jsonb; end if;
  select owner_id, owner_studio_id into v_cap from public.video_captures where id = p_capture_id;
  if not found or not public.video_owned(v_cap.owner_id, v_cap.owner_studio_id, v_c, v_s) then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'versionKey', c.version_key, 'parentId', c.parent_id, 't', c.t, 'tEnd', c.t_end, 'author', c.author,
    'fromOwner', c.from_owner, 'body', c.body, 'resolved', c.resolved, 'createdAt', c.created_at
  ) order by c.created_at), '[]'::jsonb) into v_result
  from public.video_review_comments c
  where c.capture_id = p_capture_id
    and (c.version_key = 'original' or exists (select 1 from public.video_capture_versions ver where ver.id = c.version_key and ver.capture_id = p_capture_id));
  return v_result;
end;
$$;
