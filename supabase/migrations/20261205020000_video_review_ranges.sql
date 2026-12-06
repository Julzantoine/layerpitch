-- Relecture client : un commentaire peut viser un passage (début → fin), pas seulement un instant.
-- Écrit sur le schéma UNIFIÉ des relectures (migration 20261123010000 : review_comments, review_links…, vidéo et morceau ensemble).
-- t_end est facultatif : les commentaires existants restent des instants, et une page qui ne l'envoie pas continue de fonctionner.
-- review_comment_json est partagée par toutes les lectures (client, compositeur, morceau) : tEnd y apparaît donc partout, sans autre changement.

alter table public.review_comments add column t_end numeric check (t_end is null or (t_end > t and t_end <= 86400));

create or replace function public.review_comment_json(c public.review_comments)
returns jsonb language sql immutable as $$
  select jsonb_build_object('id', c.id, 'versionKey', c.version_key, 'parentId', c.parent_id, 't', c.t, 'tEnd', c.t_end, 'author', c.author,
    'fromOwner', c.from_owner, 'body', c.body, 'resolved', c.resolved, 'createdAt', c.created_at, 'state', c.state, 'linkId', c.link_id)
$$;

-- L'ancienne signature (sans fin) doit disparaître, sinon les deux fonctions se disputeraient les mêmes appels.
drop function public.add_video_review_comment(text, text, text, numeric, text, text, uuid);

create or replace function public.add_video_review_comment(p_slug text, p_secret text, p_version_key text, p_t numeric, p_author text, p_body text, p_parent_id uuid default null, p_t_end numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_link public.review_links := public.review_link_open(p_slug, p_secret);
  v_cap text := v_link.capture_id;
  v_author text := left(btrim(coalesce(p_author, '')), 40);
  v_body text := left(btrim(coalesce(p_body, '')), 2000);
  v_t numeric := coalesce(p_t, 0);
  v_end numeric := p_t_end;
  v_parent public.review_comments;
  v_id uuid;
begin
  if v_cap is null then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
  if v_author = '' then raise exception 'prénom manquant'; end if;
  if v_body = '' then raise exception 'commentaire vide'; end if;
  if v_t < 0 or v_t > 86400 then raise exception 'instant invalide'; end if;
  if p_parent_id is not null then
    select * into v_parent from public.review_comments where id = p_parent_id and capture_id = v_cap and parent_id is null;
    if not found then raise exception 'commentaire introuvable'; end if;
    p_version_key := v_parent.version_key; v_t := v_parent.t; v_end := v_parent.t_end;
  end if;
  if v_end is not null and (v_end <= v_t or v_end > 86400) then raise exception 'instant invalide'; end if;
  if p_version_key is null or not (p_version_key = 'original'
     or exists (select 1 from public.video_capture_versions ver where ver.id = p_version_key and ver.capture_id = v_cap and ver.review_status <> 'draft')) then
    raise exception 'version introuvable';
  end if;
  if public.review_quota_full(v_link.id) then raise exception 'trop de commentaires'; end if;
  insert into public.review_comments (link_id, capture_id, version_key, parent_id, t, t_end, author, from_owner, body)
  values (v_link.id, v_cap, p_version_key, p_parent_id, v_t, v_end, v_author, false, v_body) returning id into v_id;
  insert into public.review_notices (link_id, comment_id, kind, author, excerpt) values (v_link.id, v_id, 'comment', v_author, left(v_body, 200));
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

revoke all on function public.add_video_review_comment(text, text, text, numeric, text, text, uuid, numeric) from public;
grant execute on function public.add_video_review_comment(text, text, text, numeric, text, text, uuid, numeric) to anon, authenticated;
