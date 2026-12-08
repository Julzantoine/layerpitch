-- LayerPitch — pays des visiteurs et vidéos dans les statistiques (8/12).
-- 1. Pays : seulement le code à deux lettres que Cloudflare, devant Supabase, ajoute à la requête (cf-ipcountry). Aucune
--    adresse IP n'est gardée. Posé par une valeur par défaut de colonne : log_analytics_event n'est pas modifiée, et les
--    évènements déjà enregistrés restent sans pays.
-- 2. get_my_analytics_extras : pays et vidéos d'un AdReel/pack/collection. Réservé à l'admin jusqu'au feu vert.

create or replace function public.analytics_request_country()
returns text
language sql
stable
as $$
  select case when c ~ '^[A-Z]{2}$' and c <> 'XX' then c end
  from (select upper(nullif(current_setting('request.headers', true), '')::json->>'cf-ipcountry') as c) h;
$$;
revoke execute on function public.analytics_request_country() from public, anon, authenticated;

alter table public.analytics_events add column if not exists country text;
alter table public.analytics_events alter column country set default public.analytics_request_country();

create or replace function public.get_my_analytics_extras(
  p_type text,
  p_id text,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_composer_id uuid;
  v_tier text;
  v_start timestamptz;
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_admin() then return jsonb_build_object('ok', true, 'locked', true); end if;
  select id into v_composer_id from public.composer_profiles where profile_id = auth.uid();
  if v_composer_id is null then return jsonb_build_object('ok', true, 'locked', true); end if;
  v_tier := coalesce(public.composer_effective_tier(v_composer_id), 'free');
  v_start := now() - (public.analytics_retention_days(v_tier) || ' days')::interval;
  if p_from is not null and p_from > v_start then v_start := p_from; end if;

  with scoped as (
    select * from public.analytics_events
    where owner_id = v_composer_id and entity_type = p_type and entity_id = p_id
      and created_at >= v_start and created_at <= coalesce(p_to, now())
  ),
  sessions as (
    select session_id, (array_agg(country) filter (where country is not null))[1] as country
    from scoped group by session_id
  ),
  videos as (
    select detail->>'video' as video,
      count(distinct session_id) filter (where event_name = 'video_play') as visits,
      sum(case when event_name = 'video_watch' and jsonb_typeof(detail->'seconds') = 'number' then (detail->>'seconds')::numeric end) as seconds,
      count(distinct session_id) filter (where event_name = 'video_watch') as measured
    from scoped where event_name in ('video_play', 'video_watch') and detail->>'video' is not null
    group by 1
  )
  select jsonb_build_object(
    'ok', true, 'locked', false,
    'countries', coalesce((select jsonb_agg(jsonb_build_object('country', country, 'visits', n) order by n desc, country)
                           from (select country, count(*) as n from sessions group by country) c), '[]'::jsonb),
    'sessionCountries', coalesce((select jsonb_object_agg(session_id, country) from sessions where country is not null), '{}'::jsonb),
    'videos', coalesce((select jsonb_agg(jsonb_build_object('video', video, 'visits', visits,
                          'avgSeconds', case when measured > 0 then round(seconds / measured) end) order by visits desc, video)
                        from videos), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke execute on function public.get_my_analytics_extras(text, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.get_my_analytics_extras(text, text, timestamptz, timestamptz) to authenticated;
