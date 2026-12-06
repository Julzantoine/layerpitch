-- LayerPitch — statistiques d'écoute réelles (03/12).
-- « Arrivé à la fin » ne comptait que les clics sur « Aller à la fin ». Le lecteur envoie désormais les secondes réellement
-- écoutées ('track_listen' : trackId, playId, seconds, durationSec pour un morceau statique) : « écouté jusqu'au bout » =
-- au moins 90 % de la durée. Ajoute aussi les totaux contact / réseaux sociaux (Pro). Aucune table ni signature modifiée.
-- NB : la limite de 60 évènements par minute et par adresse (log_analytics_event) reste inchangée.

create or replace function public.get_my_analytics_overview(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_bucket text default 'day',
  p_tz text default 'UTC',
  p_preview_tier text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_composer_id uuid;
  v_tier text;
  v_retention int;
  v_start timestamptz;
  v_end timestamptz := now();
  v_unit interval;
  v_first timestamp;
  v_last timestamp;
  v_n int;
  v_result jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', true, 'tier', 'free', 'locked', true);
  end if;
  select id into v_composer_id from public.composer_profiles where profile_id = v_uid;
  if v_composer_id is null then
    return jsonb_build_object('ok', true, 'tier', 'free', 'locked', true);
  end if;
  v_tier := public.composer_effective_tier(v_composer_id);
  if p_preview_tier is not null and p_preview_tier in ('free', 'starter', 'pro') and public.is_admin() then
    v_tier := p_preview_tier;
  end if;
  if v_tier is null then
    return jsonb_build_object('ok', true, 'tier', 'free', 'locked', true);
  end if;

  if p_bucket is null or p_bucket not in ('hour', 'day', 'week', 'month') then
    raise exception 'p_bucket doit valoir hour, day, week ou month';
  end if;
  if p_tz is null or not exists (select 1 from pg_timezone_names where name = p_tz) then p_tz := 'UTC'; end if;

  v_retention := public.analytics_retention_days(v_tier);
  v_start := now() - (v_retention || ' days')::interval;
  if p_from is not null and p_from > v_start then v_start := p_from; end if;
  if p_to is not null and p_to < v_end then v_end := p_to; end if;
  if v_end < v_start then v_end := v_start; end if;

  v_unit := ('1 ' || p_bucket)::interval;
  v_first := date_trunc(p_bucket, v_start at time zone p_tz);
  v_last := date_trunc(p_bucket, v_end at time zone p_tz);
  select count(*) into v_n from generate_series(v_first, v_last, v_unit);
  if v_n > 400 then
    raise exception 'Trop de périodes (%) : choisis un découpage plus large', v_n;
  end if;

  with b as (
    select generate_series(v_first, v_last, v_unit) as bucket
  ),
  scoped as (
    select * from public.analytics_events
    where owner_id = v_composer_id and created_at >= v_start and created_at <= v_end
  ),
  sessions as (
    select session_id, entity_type, entity_id, min(created_at) as opened_at,
      (array_agg(device) filter (where device is not null))[1] as device,
      count(*) filter (where event_name = 'track_play') as plays
    from scoped group by session_id, entity_type, entity_id
  ),
  visits_by_bucket as (
    select date_trunc(p_bucket, opened_at at time zone p_tz) as bucket, count(*) as n
    from sessions group by 1
  ),
  plays_by_bucket as (
    select date_trunc(p_bucket, created_at at time zone p_tz) as bucket, count(*) as n
    from scoped where event_name = 'track_play' group by 1
  ),
  ent as (
    select entity_type, entity_id, count(*) as visits, sum(plays) as plays, max(opened_at) as last_visit,
      count(*) filter (where device = 'mobile') as mobile, count(*) filter (where device is not null) as known
    from sessions group by entity_type, entity_id
  ),
  ent_visits as (
    select entity_type, entity_id, date_trunc(p_bucket, opened_at at time zone p_tz) as bucket, count(*) as n
    from sessions group by 1, 2, 3
  ),
  ent_series as (
    select e.entity_type, e.entity_id, jsonb_agg(coalesce(ev.n, 0) order by b.bucket) as series
    from ent e cross join b
    left join ent_visits ev on ev.entity_type = e.entity_type and ev.entity_id = e.entity_id and ev.bucket = b.bucket
    group by e.entity_type, e.entity_id
  ),
  ent_out as (
    select jsonb_build_object(
      'type', e.entity_type, 'id', e.entity_id,
      'name', coalesce(nullif(case e.entity_type when 'adreel' then ar.label when 'pack' then pk.title else co.title end, ''), e.entity_id),
      'visits', e.visits,
      'plays', case when v_tier = 'pro' then e.plays else null end,
      'lastVisit', e.last_visit,
      'mobileShare', case when e.known > 0 then round(100.0 * e.mobile / e.known) else null end,
      'series', es.series
    ) as o, e.visits
    from ent e
    join ent_series es on es.entity_type = e.entity_type and es.entity_id = e.entity_id
    left join public.ad_reels ar on e.entity_type = 'adreel' and ar.owner_id = v_composer_id and ar.id = e.entity_id
    left join public.packs pk on e.entity_type = 'pack' and pk.owner_id = v_composer_id and pk.id = e.entity_id
    left join public.collections co on e.entity_type = 'collection' and co.owner_id = v_composer_id and co.id = e.entity_id
  )
  select jsonb_build_object(
    'ok', true, 'tier', v_tier, 'locked', false, 'retentionDays', v_retention,
    'windowStart', v_start, 'windowEnd', v_end, 'bucket', p_bucket,
    'buckets', (select jsonb_agg(to_char(bucket, 'YYYY-MM-DD"T"HH24:MI') order by bucket) from b),
    'totals', jsonb_build_object(
      'visits', (select count(*) from sessions),
      'plays', case when v_tier = 'pro' then (select count(*) from scoped where event_name = 'track_play') else null end,
      'mobileShare', (select case when count(*) filter (where device is not null) > 0
                       then round(100.0 * count(*) filter (where device = 'mobile') / count(*) filter (where device is not null)) end from sessions),
      'items', (select count(*) from ent),
      'contacts', case when v_tier = 'pro' then (select count(*) from scoped where event_name = 'contact_submit') else null end,
      'socialClicks', case when v_tier = 'pro' then (select count(*) from scoped where event_name = 'social_click') else null end
    ),
    'series', jsonb_build_object(
      'visits', (select jsonb_agg(coalesce(v.n, 0) order by b.bucket) from b left join visits_by_bucket v on v.bucket = b.bucket),
      'plays', case when v_tier = 'pro'
                 then (select jsonb_agg(coalesce(p.n, 0) order by b.bucket) from b left join plays_by_bucket p on p.bucket = b.bucket)
                 else null end
    ),
    'entities', coalesce((select jsonb_agg(o order by visits desc) from (select o, visits from ent_out order by visits desc limit 200) t), '[]'::jsonb)
  ) into v_result;

  -- Compte Free : APERÇU seulement (décision du 23 septembre). Aucun chiffre réel ne quitte la base :
  -- ni totaux, ni dates de dernière visite, ni valeurs de série. Restent la FORME des courbes
  -- (séries ramenées à 0-100 par rapport à leur maximum), l'ordre des AdReels/packs et leurs noms.
  -- L'écran affiche des chiffres factices floutés par-dessus -- un simple flou CSS aurait suffi à
  -- l'œil, mais aurait laissé les vraies valeurs lisibles dans la réponse réseau.
  if v_tier = 'free' then
    v_result := jsonb_build_object(
      'ok', true, 'tier', 'free', 'locked', false, 'teaser', true, 'retentionDays', v_retention,
      'windowStart', v_start, 'windowEnd', v_end, 'bucket', p_bucket,
      'buckets', v_result->'buckets',
      'totals', jsonb_build_object('visits', null, 'plays', null, 'mobileShare', null, 'items', null),
      'series', jsonb_build_object('visits', public.analytics_normalize_series(v_result->'series'->'visits'), 'plays', null),
      'entities', coalesce((
        select jsonb_agg(jsonb_build_object(
          'type', e->>'type', 'id', e->>'id', 'name', e->>'name',
          'visits', null, 'plays', null, 'lastVisit', null, 'mobileShare', null,
          'series', public.analytics_normalize_series(e->'series')
        ))
        from jsonb_array_elements(v_result->'entities') e
      ), '[]'::jsonb)
    );
  end if;

  return v_result;
end;
$$;
grant execute on function public.get_my_analytics_overview(timestamptz, timestamptz, text, text, text) to authenticated;

create or replace function public.get_my_analytics_entity(
  p_type text,
  p_id text,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_bucket text default 'day',
  p_tz text default 'UTC',
  p_preview_tier text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_composer_id uuid;
  v_tier text;
  v_retention int;
  v_start timestamptz;
  v_end timestamptz := now();
  v_unit interval;
  v_first timestamp;
  v_last timestamp;
  v_n int;
  v_name text;
  v_result jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', true, 'tier', 'free', 'locked', true);
  end if;
  select id into v_composer_id from public.composer_profiles where profile_id = v_uid;
  if v_composer_id is null then
    return jsonb_build_object('ok', true, 'tier', 'free', 'locked', true);
  end if;
  v_tier := public.composer_effective_tier(v_composer_id);
  if p_preview_tier is not null and p_preview_tier in ('free', 'starter', 'pro') and public.is_admin() then
    v_tier := p_preview_tier;
  end if;
  if v_tier is null or v_tier not in ('starter', 'pro') then
    return jsonb_build_object('ok', true, 'tier', 'free', 'locked', true);
  end if;
  if p_type is null or p_type not in ('adreel', 'pack', 'collection') or p_id is null then
    raise exception 'p_type doit valoir adreel, pack ou collection, et p_id est obligatoire';
  end if;
  if p_bucket is null or p_bucket not in ('hour', 'day', 'week', 'month') then
    raise exception 'p_bucket doit valoir hour, day, week ou month';
  end if;
  if p_tz is null or not exists (select 1 from pg_timezone_names where name = p_tz) then p_tz := 'UTC'; end if;

  v_retention := public.analytics_retention_days(v_tier);
  v_start := now() - (v_retention || ' days')::interval;
  if p_from is not null and p_from > v_start then v_start := p_from; end if;
  if p_to is not null and p_to < v_end then v_end := p_to; end if;
  if v_end < v_start then v_end := v_start; end if;

  v_unit := ('1 ' || p_bucket)::interval;
  v_first := date_trunc(p_bucket, v_start at time zone p_tz);
  v_last := date_trunc(p_bucket, v_end at time zone p_tz);
  select count(*) into v_n from generate_series(v_first, v_last, v_unit);
  if v_n > 400 then
    raise exception 'Trop de périodes (%) : choisis un découpage plus large', v_n;
  end if;

  if p_type = 'adreel' then
    select nullif(label, '') into v_name from public.ad_reels where owner_id = v_composer_id and id = p_id;
  elsif p_type = 'pack' then
    select nullif(title, '') into v_name from public.packs where owner_id = v_composer_id and id = p_id;
  else
    select nullif(title, '') into v_name from public.collections where owner_id = v_composer_id and id = p_id;
  end if;

  with b as (
    select generate_series(v_first, v_last, v_unit) as bucket
  ),
  scoped as (
    select * from public.analytics_events
    where owner_id = v_composer_id and entity_type = p_type and entity_id = p_id
      and created_at >= v_start and created_at <= v_end
  ),
  sessions as (
    select session_id, min(created_at) as opened_at,
      (array_agg(device) filter (where device is not null))[1] as device,
      count(*) filter (where event_name = 'track_play') as plays
    from scoped group by session_id
  ),
  visits_by_bucket as (
    select date_trunc(p_bucket, opened_at at time zone p_tz) as bucket, count(*) as n from sessions group by 1
  ),
  plays_by_bucket as (
    select date_trunc(p_bucket, created_at at time zone p_tz) as bucket, count(*) as n
    from scoped where event_name = 'track_play' group by 1
  ),
  -- Écoute réelle (03/12) : secondes par lecture (track_listen), durée connue pour les morceaux statiques seulement.
  listens as (
    select session_id, detail->>'playId' as play_id, sum((detail->>'seconds')::numeric) as seconds
    from scoped where event_name = 'track_listen' and jsonb_typeof(detail->'seconds') = 'number' and detail->>'playId' is not null
    group by 1, 2
  ),
  durations as (
    select detail->>'trackId' as track_id, max((detail->>'durationSec')::numeric) as duration
    from scoped where event_name = 'track_listen' and jsonb_typeof(detail->'durationSec') = 'number' group by 1
  ),
  track_plays as (
    select session_id, detail->>'trackId' as track_id, detail->>'playId' as play_id,
      lead(detail->>'trackId') over (partition by session_id order by created_at) as next_track_id
    from scoped where event_name = 'track_play'
  ),
  measured as (
    -- Une lecture sans playId date d'avant la mesure : ni « écoutée jusqu'au bout » ni « sautée ».
    select tp.track_id, tp.next_track_id, d.duration,
      case when tp.play_id is not null then coalesce(l.seconds, 0) end as seconds,
      case when tp.play_id is not null and d.duration > 0 then coalesce(l.seconds, 0) >= 0.9 * d.duration end as heard_full
    from track_plays tp
    left join listens l on l.session_id = tp.session_id and l.play_id = tp.play_id
    left join durations d on d.track_id = tp.track_id
  ),
  track_stats as (
    select track_id, count(*) as plays,
      count(heard_full) as completable,
      count(*) filter (where heard_full) as reached_end,
      count(*) filter (where not heard_full and next_track_id is distinct from track_id and next_track_id is not null) as skipped,
      round(avg(seconds)) as avg_seconds
    from measured where track_id is not null
    group by track_id
  )
  select jsonb_build_object(
    'ok', true, 'tier', v_tier, 'locked', false, 'retentionDays', v_retention,
    'windowStart', v_start, 'windowEnd', v_end, 'bucket', p_bucket,
    'entity', jsonb_build_object('type', p_type, 'id', p_id, 'name', coalesce(v_name, p_id)),
    'buckets', (select jsonb_agg(to_char(bucket, 'YYYY-MM-DD"T"HH24:MI') order by bucket) from b),
    'totals', jsonb_build_object(
      'visits', (select count(*) from sessions),
      'plays', case when v_tier = 'pro' then (select count(*) from scoped where event_name = 'track_play') else null end,
      'mobile', (select count(*) from sessions where device = 'mobile'),
      'desktop', (select count(*) from sessions where device = 'desktop'),
      'unknownDevice', (select count(*) from sessions where device is null),
      'contacts', case when v_tier = 'pro' then (select count(*) from scoped where event_name = 'contact_submit') else null end,
      'socialClicks', case when v_tier = 'pro' then (select count(*) from scoped where event_name = 'social_click') else null end
    ),
    'series', jsonb_build_object(
      'visits', (select jsonb_agg(coalesce(v.n, 0) order by b.bucket) from b left join visits_by_bucket v on v.bucket = b.bucket),
      'plays', case when v_tier = 'pro'
                 then (select jsonb_agg(coalesce(p.n, 0) order by b.bucket) from b left join plays_by_bucket p on p.bucket = b.bucket)
                 else null end
    ),
    'tracks', case when v_tier = 'pro' then coalesce((
      select jsonb_agg(jsonb_build_object(
        'trackId', ts.track_id, 'title', coalesce(nullif(t.title, ''), ts.track_id),
        'plays', ts.plays, 'reachedEnd', ts.reached_end, 'skipped', ts.skipped,
        'completable', ts.completable, 'avgSeconds', ts.avg_seconds
      ) order by ts.plays desc)
      from track_stats ts left join public.tracks t on t.owner_id = v_composer_id and t.id = ts.track_id
    ), '[]'::jsonb) else null end,
    'interactions', case when v_tier = 'pro' then coalesce((
      select jsonb_agg(jsonb_build_object('name', event_name, 'count', n) order by n desc)
      from (select event_name, count(*) as n from scoped
            where event_name in ('intensity_change', 'voice_solo_toggle', 'voice_mute_toggle', 'voice_volume_change',
                                 'stinger_play', 'pool_refresh', 'seq_branch_select', 'embr_loop_select', 'fx_trigger')
            group by event_name) i
    ), '[]'::jsonb) else null end,
    -- Boutons d'effet (24/09) : appuis d'ACTIVATION par bouton, et dans combien de visites. Pro seulement, comme le
    -- reste du détail. Le Backstage retrouve le nom du bouton et du morceau dans sa bibliothèque.
    'fxButtons', case when v_tier = 'pro' then coalesce((
      select jsonb_agg(jsonb_build_object('trackId', track_id, 'triggerId', trigger_id, 'presses', presses, 'sessions', sessions)
                       order by presses desc)
      from (select detail->>'trackId' as track_id, detail->>'triggerId' as trigger_id,
                   count(*) as presses, count(distinct session_id) as sessions
            from scoped
            where event_name = 'fx_trigger' and detail->>'active' = 'true' and detail->>'triggerId' is not null
            group by 1, 2) f
    ), '[]'::jsonb) else null end,
    'recentSessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sessionId', session_id, 'openedAt', opened_at, 'device', device,
        'plays', case when v_tier = 'pro' then plays else null end
      ) order by opened_at desc)
      from (select * from sessions order by opened_at desc limit 15) rs
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;
grant execute on function public.get_my_analytics_entity(text, text, timestamptz, timestamptz, text, text, text) to authenticated;

create or replace function public.get_my_analytics(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_composer_id uuid;
  v_tier text;
  v_retention_days int;
  v_window_start timestamptz;
  v_window_end timestamptz := now();
  v_sessions jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', true, 'tier', 'free', 'locked', true, 'sessions', '[]'::jsonb);
  end if;

  select id into v_composer_id from public.composer_profiles where profile_id = v_uid;
  if v_composer_id is null then
    -- Aucun profil compositeur pour l'instant (n'a jamais publié) : même chose qu'un palier Free.
    return jsonb_build_object('ok', true, 'tier', 'free', 'locked', true, 'sessions', '[]'::jsonb);
  end if;

  v_tier := public.composer_effective_tier(v_composer_id);
  if v_tier is null or v_tier = 'free' then
    return jsonb_build_object('ok', true, 'tier', 'free', 'locked', true, 'sessions', '[]'::jsonb);
  end if;

  v_retention_days := public.analytics_retention_days(v_tier);
  v_window_start := now() - (v_retention_days || ' days')::interval;
  -- Filtre par plage de dates : Pro uniquement (grille validée), toujours resserré dans la fenêtre
  -- de rétention plutôt que de faire confiance à une plage arbitraire fournie par le client.
  if v_tier = 'pro' then
    if p_from is not null and p_from > v_window_start then v_window_start := p_from; end if;
    if p_to is not null and p_to < v_window_end then v_window_end := p_to; end if;
  end if;
  if v_window_end < v_window_start then v_window_end := v_window_start; end if;

  if v_tier = 'starter' then
    -- Starter : agrégé en sessions directement en SQL -- aucune ligne d'événement individuelle ni
    -- `detail` ne quitte jamais la base pour ce palier.
    select coalesce(jsonb_agg(s order by (s->>'openedAt') desc), '[]'::jsonb) into v_sessions
    from (
      select jsonb_build_object(
        'sessionId', session_id, 'type', entity_type, 'entityId', entity_id,
        'openedAt', min(created_at), 'device', (array_agg(device) filter (where device is not null))[1]
      ) as s
      from public.analytics_events
      where owner_id = v_composer_id and created_at >= v_window_start and created_at <= v_window_end
      group by session_id, entity_type, entity_id
    ) grouped;
  else
    -- Pro : détail complet. "jusqu'où, sauté ou non" reste une INFÉRENCE à partir des marqueurs
    -- discrets déjà trackés (pas de mesure continue de progression de lecture) : reachedEnd si un
    -- go_to_end_click existe pour ce morceau dans la session, skipped si un autre morceau démarre
    -- ensuite sans que celui-ci ait atteint sa fin (repérage par fenêtrage LEAD, même heuristique
    -- que la piste Umami abandonnée).
    with scoped as (
      select * from public.analytics_events
      where owner_id = v_composer_id and created_at >= v_window_start and created_at <= v_window_end
    ),
    listens as (
      select session_id, detail->>'playId' as play_id, sum((detail->>'seconds')::numeric) as seconds
      from scoped where event_name = 'track_listen' and jsonb_typeof(detail->'seconds') = 'number' and detail->>'playId' is not null
      group by 1, 2
    ),
    durations as (
      select detail->>'trackId' as track_id, max((detail->>'durationSec')::numeric) as duration
      from scoped where event_name = 'track_listen' and jsonb_typeof(detail->'durationSec') = 'number' group by 1
    ),
    track_plays as (
      select session_id, detail->>'trackId' as track_id, detail->>'playId' as play_id, created_at,
        lead(detail->>'trackId') over (partition by session_id order by created_at) as next_track_id
      from scoped where event_name = 'track_play'
    ),
    tracks as (
      select tp.session_id,
        jsonb_agg(jsonb_build_object(
          'trackId', tp.track_id, 'playedAt', tp.created_at,
          'seconds', case when tp.play_id is not null then round(coalesce(l.seconds, 0)) end,
          'reachedEnd', coalesce(tp.play_id is not null and coalesce(l.seconds, 0) >= 0.9 * d.duration, false),
          'skipped', coalesce(tp.play_id is not null and coalesce(l.seconds, 0) < 0.9 * d.duration
                              and tp.next_track_id is not null and tp.next_track_id is distinct from tp.track_id, false)
        ) order by tp.created_at) as tracks
      from track_plays tp
      left join listens l on l.session_id = tp.session_id and l.play_id = tp.play_id
      left join durations d on d.track_id = tp.track_id
      group by tp.session_id
    ),
    interactions as (
      select session_id,
        jsonb_agg(jsonb_build_object('name', event_name, 'at', created_at, 'detail', detail) order by created_at) as interactions
      from scoped
      where event_name in ('intensity_change', 'voice_solo_toggle', 'voice_mute_toggle', 'voice_volume_change', 'stinger_play', 'pool_refresh',
                         'seq_branch_select', 'embr_loop_select', 'fx_trigger')
      group by session_id
    ),
    session_meta as (
      select session_id, entity_type, entity_id, min(created_at) as opened_at,
        (array_agg(device) filter (where device is not null))[1] as device
      from scoped
      group by session_id, entity_type, entity_id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'sessionId', sm.session_id, 'type', sm.entity_type, 'entityId', sm.entity_id,
      'openedAt', sm.opened_at, 'device', sm.device,
      'tracks', coalesce(t.tracks, '[]'::jsonb),
      'interactions', coalesce(i.interactions, '[]'::jsonb)
    ) order by sm.opened_at desc), '[]'::jsonb)
    into v_sessions
    from session_meta sm
    left join tracks t on t.session_id = sm.session_id
    left join interactions i on i.session_id = sm.session_id;
  end if;

  return jsonb_build_object(
    'ok', true, 'tier', v_tier, 'locked', false,
    'retentionDays', v_retention_days,
    'windowStart', v_window_start, 'windowEnd', v_window_end,
    'sessions', v_sessions
  );
end;
$$;
grant execute on function public.get_my_analytics(timestamptz, timestamptz) to authenticated;
