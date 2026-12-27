-- LayerPitch — Onglet « Jeu » d'un Projet, étape 1 (27/12, cadrage layerpitch-docs/2026-12-27-onglet-jeu-adresse-versions-validation-cadrage.md).
-- Le jeu envoie des faits (« echec_au_roi », « tension = 0,7 ») à une adresse avec une clé (Edge Function game-signal) ; l'onglet
-- ouvert les reçoit et joue le son de la ligne correspondante. Une ligne ne recopie aucun son : elle pointe vers un objet du Projet.
-- La table des versions existe dès maintenant (une seule version 1.0 par ligne) pour ne rien déplacer à l'étape 2.
-- Tables fermées comme tout le Projet. Réservé à l'admin LayerPitch jusqu'au feu vert :
--   select public.set_feature_released('project_game', true);

create table public.project_game_access (
  project_id uuid primary key references public.projects(id) on delete cascade,
  key_hash text not null unique,          -- empreinte sha256 ; la clé elle-même n'est montrée qu'une fois
  key_hint text not null,                 -- quatre derniers caractères, pour la reconnaître
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  window_start timestamptz not null default now(),  -- limite de cadence
  window_count integer not null default 0,
  day_start date not null default current_date,      -- quota journalier (la clé est lisible dans le jeu)
  day_count integer not null default 0
);

create table public.project_game_lines (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  message text not null check (message ~ '^[a-z0-9_]{1,60}$'),
  label text not null default '' check (length(label) <= 120),
  kind text not null check (kind in ('action', 'value', 'stinger')),
  position integer not null default 0,
  current_version_id uuid,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, message)
);

create table public.project_game_line_versions (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references public.project_game_lines(id) on delete cascade,
  major integer not null default 1,
  minor integer not null default 0,
  command text not null check (command in ('play', 'stop', 'part', 'intensity', 'sfx')),
  asset_id uuid references public.project_assets(id) on delete set null,
  params jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (line_id, major, minor)
);
alter table public.project_game_lines
  add constraint project_game_lines_current_fk foreign key (current_version_id) references public.project_game_line_versions(id) on delete set null;

create table public.project_game_journal (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  message text not null,
  value double precision,
  source text not null check (source in ('game', 'simulated')),
  count integer not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index project_game_journal_idx on public.project_game_journal (project_id, id desc);

alter table public.project_game_access enable row level security;
alter table public.project_game_lines enable row level security;
alter table public.project_game_line_versions enable row level security;
alter table public.project_game_journal enable row level security;
revoke all on public.project_game_access, public.project_game_lines, public.project_game_line_versions, public.project_game_journal from anon, authenticated;

insert into public.feature_flags (key, description) values
  ('project_game', 'Onglet « Jeu » des Projets (27/12) : adresse et clé pour le jeu, lignes reliées à un son, journal ; get/save/delete_project_game*, Edge Function game-signal.')
on conflict (key) do nothing;

-- Droit commun : membre du Projet + feu vert (ou admin). Renvoie le rôle.
create or replace function public.assert_project_game_access(p_project_id uuid, p_admin boolean default false)
returns text language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.assert_project_role(p_project_id, p_admin);
begin
  if not public.feature_released('project_game', auth.uid()) then
    raise exception 'L''onglet Jeu n''est pas encore ouvert' using hint = 'locked';
  end if;
  return v_role;
end;
$$;
revoke execute on function public.assert_project_game_access(uuid, boolean) from public, anon, authenticated;

create or replace function public.get_project_game(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.assert_project_game_access(p_project_id);
begin
  return jsonb_build_object(
    'canManageKey', v_role = 'admin',
    'key', (select jsonb_build_object('hint', a.key_hint, 'createdAt', a.created_at,
        'active', coalesce(public.project_role(a.project_id, a.created_by) = 'admin', false)) from public.project_game_access a where a.project_id = p_project_id),
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'message', l.message, 'label', l.label, 'kind', l.kind, 'version', v.major || '.' || v.minor,
        'command', v.command, 'assetId', v.asset_id, 'params', v.params) order by l.position desc, l.created_at desc)
      from public.project_game_lines l join public.project_game_line_versions v on v.id = l.current_version_id
      where l.project_id = p_project_id), '[]'::jsonb),
    'journal', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'message', j.message, 'value', j.value, 'source', j.source, 'count', j.count, 'at', j.last_at) order by j.id desc)
      from (select * from public.project_game_journal where project_id = p_project_id order by id desc limit 200) j), '[]'::jsonb));
end;
$$;

-- Nouvelle clé (remplace l'ancienne). Réservé à l'admin du Projet. La clé en clair n'est renvoyée qu'ici.
create or replace function public.create_project_game_key(p_project_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_key text;
begin
  perform public.assert_project_game_access(p_project_id, true);
  v_key := 'lpg_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.project_game_access (project_id, key_hash, key_hint, created_by)
  values (p_project_id, encode(sha256(convert_to(v_key, 'UTF8')), 'hex'), right(v_key, 4), auth.uid())
  on conflict (project_id) do update set key_hash = excluded.key_hash, key_hint = excluded.key_hint,
    created_by = excluded.created_by, created_at = now();
  return v_key;
end;
$$;

create or replace function public.revoke_project_game_key(p_project_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_project_game_access(p_project_id, true);
  delete from public.project_game_access where project_id = p_project_id;
end;
$$;

-- Crée (sans id) ou modifie une ligne et sa version courante. Le geste doit convenir au type :
--   action  : play (morceau ou audio), stop, part (partie d'un morceau, params.index), sfx ;
--   value   : intensity (agit sur la musique en cours, sans son à lui) ;
--   stinger : sfx (un audio joué une fois par-dessus la musique, sans la couper).
create or replace function public.save_project_game_line(p_project_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_message text := lower(btrim(coalesce(p->>'message', '')));
  v_label text := btrim(coalesce(p->>'label', ''));
  v_kind text := p->>'kind';
  v_command text := p->>'command';
  v_asset uuid := nullif(p->>'assetId', '')::uuid;
  v_asset_kind text;
  v_params jsonb := '{}'::jsonb;
  v_version uuid;
begin
  perform public.assert_project_game_access(p_project_id);
  if v_message !~ '^[a-z0-9_]{1,60}$' then raise exception 'Message : 60 caractères au plus, lettres sans accent, chiffres et _'; end if;
  if length(v_label) > 120 then raise exception 'Nom : 120 caractères au plus'; end if;
  if not coalesce((v_kind = 'action' and v_command in ('play', 'stop', 'part', 'sfx'))
      or (v_kind = 'value' and v_command = 'intensity')
      or (v_kind = 'stinger' and v_command = 'sfx'), false) then
    raise exception 'Ce geste ne convient pas à ce type de message';
  end if;
  if v_command in ('play', 'sfx') then
    select kind into v_asset_kind from public.project_assets where id = v_asset and project_id = p_project_id;
    if not coalesce((v_command = 'play' and v_asset_kind in ('track', 'audio')) or (v_command = 'sfx' and v_asset_kind = 'audio'), false) then
      raise exception 'Choisis un son de ce Projet';
    end if;
  else
    v_asset := null;
  end if;
  if v_command = 'part' then
    v_params := jsonb_build_object('index', greatest(0, least(99, coalesce((p->'params'->>'index')::int, 0))));
  end if;
  if exists (select 1 from public.project_game_lines where project_id = p_project_id and message = v_message and id is distinct from v_id) then
    raise exception 'Ce message est déjà utilisé par une autre ligne';
  end if;

  if v_id is null then
    if (select count(*) from public.project_game_lines where project_id = p_project_id) >= 200 then raise exception '200 lignes au plus'; end if;
    insert into public.project_game_lines (project_id, message, label, kind, position, created_by)
    values (p_project_id, v_message, v_label, v_kind,
      coalesce((select max(position) + 1 from public.project_game_lines where project_id = p_project_id), 0), auth.uid())
    returning id into v_id;
    insert into public.project_game_line_versions (line_id, command, asset_id, params, created_by)
    values (v_id, v_command, v_asset, v_params, auth.uid()) returning id into v_version;
    update public.project_game_lines set current_version_id = v_version where id = v_id;
  else
    update public.project_game_lines set message = v_message, label = v_label, kind = v_kind, updated_at = now()
    where id = v_id and project_id = p_project_id returning current_version_id into v_version;
    if not found then raise exception 'Ligne introuvable'; end if;
    update public.project_game_line_versions set command = v_command, asset_id = v_asset, params = v_params where id = v_version;
  end if;
  return v_id;
end;
$$;

create or replace function public.delete_project_game_line(p_line_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_project uuid;
begin
  select project_id into v_project from public.project_game_lines where id = p_line_id;
  if v_project is null then raise exception 'Ligne introuvable'; end if;
  perform public.assert_project_game_access(v_project);
  delete from public.project_game_lines where id = p_line_id;
end;
$$;

-- Écrit dans le journal (interne). Même message et même valeur dans les 5 s après le dernier : on compte au lieu d'ajouter.
create or replace function public.log_game_signal(p_project_id uuid, p_message text, p_value double precision, p_source text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_last public.project_game_journal; v_id bigint;
begin
  select * into v_last from public.project_game_journal where project_id = p_project_id order by id desc limit 1;
  if found and v_last.message = p_message and v_last.value is not distinct from p_value and v_last.source = p_source
     and v_last.last_at > now() - interval '5 seconds' then
    update public.project_game_journal set count = count + 1, last_at = now() where id = v_last.id;
    return v_last.id;
  end if;
  insert into public.project_game_journal (project_id, message, value, source) values (p_project_id, p_message, p_value, p_source) returning id into v_id;
  delete from public.project_game_journal where project_id = p_project_id
    and id < (select id from public.project_game_journal where project_id = p_project_id order by id desc offset 199 limit 1);
  return v_id;
end;
$$;
revoke execute on function public.log_game_signal(uuid, text, double precision, text) from public, anon, authenticated;

-- Message venu du jeu : la clé fait foi (réservé à l'Edge Function, service_role). Par Projet : 100 messages par 10 s et 20 000 par jour,
-- messages invalides compris. La clé cesse de valoir quand la personne qui l'a créée n'administre plus le Projet.
create or replace function public.record_game_signal(p_key_hash text, p_message text, p_value double precision default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.project_game_access; v_count integer; v_day integer;
begin
  select * into a from public.project_game_access where key_hash = p_key_hash for update;
  -- Feu vert fermé : seules les clés créées par un admin LayerPitch fonctionnent. Projet archivé : plus rien n'entre.
  if not found or not public.feature_released('project_game', a.created_by)
     or public.project_role(a.project_id, a.created_by) is distinct from 'admin'
     or exists (select 1 from public.projects where id = a.project_id and archived_at is not null) then
    return jsonb_build_object('ok', false, 'error', 'key');
  end if;
  v_day := case when a.day_start = current_date then a.day_count + 1 else 1 end;
  if v_day > 20000 then return jsonb_build_object('ok', false, 'error', 'quota'); end if;
  v_count := case when a.window_start > now() - interval '10 seconds' then a.window_count + 1 else 1 end;
  if v_count > 100 then return jsonb_build_object('ok', false, 'error', 'rate'); end if;
  update public.project_game_access set window_count = v_count, day_count = v_day, day_start = current_date,
    window_start = case when v_count = 1 then now() else window_start end where project_id = a.project_id;
  if coalesce(p_message, '') !~ '^[a-z0-9_]{1,60}$' or p_value in ('NaN'::double precision, 'Infinity'::double precision, '-Infinity'::double precision) then
    return jsonb_build_object('ok', false, 'error', 'message');
  end if;
  perform public.log_game_signal(a.project_id, p_message, p_value, 'game');
  return jsonb_build_object('ok', true, 'projectId', a.project_id,
    'known', exists (select 1 from public.project_game_lines where project_id = a.project_id and message = p_message));
end;
$$;
revoke execute on function public.record_game_signal(text, text, double precision) from public, anon, authenticated;
grant execute on function public.record_game_signal(text, text, double precision) to service_role;

-- Bouton « Simuler » : même journal, marqué « simulé ».
create or replace function public.simulate_game_signal(p_project_id uuid, p_message text, p_value double precision default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_project_game_access(p_project_id);
  if coalesce(p_message, '') !~ '^[a-z0-9_]{1,60}$' then raise exception 'Message invalide'; end if;
  perform public.log_game_signal(p_project_id, p_message, p_value, 'simulated');
end;
$$;

revoke execute on function public.get_project_game(uuid), public.create_project_game_key(uuid), public.revoke_project_game_key(uuid),
  public.save_project_game_line(uuid, jsonb), public.delete_project_game_line(uuid), public.simulate_game_signal(uuid, text, double precision) from public, anon;
grant execute on function public.get_project_game(uuid), public.create_project_game_key(uuid), public.revoke_project_game_key(uuid),
  public.save_project_game_line(uuid, jsonb), public.delete_project_game_line(uuid), public.simulate_game_signal(uuid, text, double precision) to authenticated;
