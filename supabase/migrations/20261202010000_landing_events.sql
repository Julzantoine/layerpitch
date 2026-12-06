-- LayerPitch — tableau « Accueil » de l'admin (02/12).
--
-- La page d'accueil de www.layerpitch.com envoyait ses mesures à Umami seulement, dont l'accès automatique est payant. Elles sont
-- AUSSI écrites ici (Umami continue de les recevoir). Décisions de Jules-Antoine (02/12) : même patron que le tutoriel
-- (identifiant tiré au hasard par visite, sans cookie, ni e-mail, ni lien avec un compte) ; conservation 13 mois.

create table public.landing_events (
  id bigserial primary key,
  session_id text not null,
  event_name text not null,
  target text,
  lang text,
  device text,
  origin text,
  created_at timestamptz not null default now()
);
create index landing_events_created_idx on public.landing_events(created_at desc);
alter table public.landing_events enable row level security;

create or replace function public.log_landing_event(
  p_session_id text,
  p_event_name text,
  p_detail jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ip text;
  v_bucket text;
  v_count int;
begin
  -- Rejet silencieux : le suivi ne doit jamais faire échouer la page.
  if p_session_id is null or length(p_session_id) = 0 or length(p_session_id) > 100 then return; end if;
  if p_event_name is null or p_event_name not in
     ('visit', 'demo_sound', 'demo_layer', 'demo_link', 'read', 'path_click', 'rail_click', 'tutorials_click', 'signup') then return; end if;
  if p_detail is null or jsonb_typeof(p_detail) <> 'object' then p_detail := '{}'::jsonb; end if;

  v_ip := coalesce(
    nullif(split_part(current_setting('request.headers', true)::json->>'x-forwarded-for', ',', 1), ''),
    p_session_id
  );
  v_bucket := 'landing:' || v_ip || ':' || floor(extract(epoch from now()) / 60)::text;
  insert into public.analytics_write_rate_limit (bucket_key, event_count)
    values (v_bucket, 1)
    on conflict (bucket_key) do update set event_count = analytics_write_rate_limit.event_count + 1
    returning event_count into v_count;
  if v_count > 60 then return; end if;

  -- Seuls les champs connus sont gardés, tronqués.
  insert into public.landing_events (session_id, event_name, target, lang, device, origin)
    values (p_session_id, p_event_name,
            nullif(left(p_detail->>'target', 40), ''),
            case when p_detail->>'lang' in ('fr', 'en') then p_detail->>'lang' end,
            case when p_detail->>'device' in ('mobile', 'desktop') then p_detail->>'device' end,
            nullif(left(p_detail->>'origin', 250), ''));
end;
$$;
grant execute on function public.log_landing_event(text, text, jsonb) to anon, authenticated;

-- Lecture, admin seulement. p_days : 7, 30 ou 0 (= tout). Tout compte des visites distinctes.
create or replace function public.admin_landing_stats(p_days int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_from timestamptz;
  v_result jsonb;
begin
  if not public.is_admin() then raise exception 'Réservé aux administrateurs'; end if;
  v_from := case when coalesce(p_days, 0) > 0 then now() - make_interval(days => p_days) else '-infinity'::timestamptz end;

  with ev as (select * from public.landing_events where created_at >= v_from),
  visits as (
    select session_id,
           max(lang) as lang, max(device) as device, max(origin) as origin,
           bool_or(event_name = 'signup') as signed
    from ev group by session_id
  )
  select jsonb_build_object(
    'visits', (select count(*) from visits),
    'signups', (select count(*) from visits where signed),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('name', x.event_name, 'target', x.target, 'visits', x.n) order by x.event_name, x.target)
      from (select event_name, target, count(distinct session_id) as n from ev group by event_name, target) x), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('origin', x.origin, 'visits', x.n, 'signups', x.s) order by x.n desc, x.origin)
      from (select origin, count(*) as n, count(*) filter (where signed) as s from visits group by origin) x), '[]'::jsonb),
    'langs', coalesce((select jsonb_object_agg(coalesce(x.lang, '?'), x.n) from (select lang, count(*) as n from visits group by lang) x), '{}'::jsonb),
    'devices', coalesce((select jsonb_object_agg(coalesce(x.device, '?'), x.n) from (select device, count(*) as n from visits group by device) x), '{}'::jsonb),
    'series', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'visits', coalesce(s.visits, 0), 'signups', coalesce(s.signups, 0)) order by d.day)
      from (select generate_series(
              (select least(coalesce(nullif(v_from, '-infinity'::timestamptz), min(created_at)), now())::date from public.landing_events),
              now()::date, interval '1 day')::date as day) d
      left join (
        select created_at::date as day, count(distinct session_id) as visits,
               count(distinct session_id) filter (where event_name = 'signup') as signups
        from ev group by 1
      ) s on s.day = d.day), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.admin_landing_stats(int) from public, anon;
grant execute on function public.admin_landing_stats(int) to authenticated;

-- Conservation : 13 mois, effacement chaque nuit.
create or replace function public.purge_old_landing_events()
returns void
language sql
security definer
set search_path = public
as $$ delete from public.landing_events where created_at < now() - interval '13 months'; $$;
revoke all on function public.purge_old_landing_events() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('purge-landing-events', '15 3 * * *', 'select public.purge_old_landing_events();');
