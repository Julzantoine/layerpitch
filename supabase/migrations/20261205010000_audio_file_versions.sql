-- LayerPitch — historique des versions des fichiers audio, premier lot (04/12, cadrage validé le 01/12 :
-- layerpitch-docs/2026-12-01-historique-versions-audio-cadrage.md).
--
-- Un fichier remplacé n'est plus écrasé depuis le 01/12 (nom neuf à chaque envoi). Cette table garde la trace des versions
-- successives d'un même emplacement audio : une « lignée » (lineage) réunit les fichiers qui se sont succédé. Pas besoin
-- d'identifiant dans la fiche du morceau : le fichier en place suffit à retrouver sa lignée, même si l'emplacement est déplacé.
--   - replaced_at null : la version en place ; sinon une ancienne version ;
--   - settings : les réglages liés au fichier au moment où il a été remplacé (durée, mesures, tempo, niveau…), lus en base ;
--   - 10 anciennes versions par lignée (audio_history_keep()) : au-delà, la plus ancienne quitte l'historique et la fonction
--     renvoie son nom ; le Backstage demande alors son effacement, que create-media-signed-url refuse si un fan s'en sert.
-- Table privée (aucune policy) : seulement les fonctions ci-dessous. Les lecteurs publics ne changent pas.
-- Admin seulement jusqu'au feu vert :
--   select public.set_feature_released('audio_history', true);
insert into public.feature_flags (key, description) values
  ('audio_history', 'Historique des versions des fichiers audio (04/12) — enregistrement, écoute et retour à une version ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;

create table if not exists public.audio_file_versions (
  id bigint generated always as identity primary key,
  owner_id uuid not null references public.composer_profiles(id) on delete cascade,
  track_id text references public.tracks(id) on delete cascade,
  sfx_id text references public.sfx_library(id) on delete cascade,
  lineage uuid not null,
  file text not null,
  original_name text,
  settings jsonb not null default '{}'::jsonb,
  size_bytes bigint,
  note text,
  created_at timestamptz,  -- mise en place ; null = fichier déjà là avant l'historique (date inconnue)
  replaced_at timestamptz, -- null = version en place
  check ((track_id is null) <> (sfx_id is null))
);
create unique index if not exists audio_file_versions_file_idx on public.audio_file_versions((coalesce(track_id, 'sfx-' || sfx_id)), lineage, file);
create index if not exists audio_file_versions_owner_idx on public.audio_file_versions(owner_id);
alter table public.audio_file_versions enable row level security;

create or replace function public.audio_history_keep() returns int language sql immutable as $$ select 10 $$;

-- Compte appelant autorisé (feu vert ou admin) : son id compositeur, sinon null.
create or replace function public.audio_history_composer() returns uuid
language sql stable security definer set search_path = public as $$
  select case when public.feature_released('audio_history', auth.uid()) then public.current_composer_id() end
$$;

-- L'objet qui porte ce fichier dans la fiche enregistrée du morceau ou du Sfx (null si absent).
create or replace function public.audio_file_object(p_kind text, p_item_id text, p_file text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_doc jsonb; v_obj jsonb;
begin
  if p_kind = 'sfx' then
    select jsonb_build_array(s.alternatives) into v_doc from public.sfx_library s where s.id = p_item_id;
  else
    select jsonb_build_array(t.layers, t.intro, t.outro, t.loops, t.sections,
        (select coalesce(jsonb_agg(sl.alternatives), '[]'::jsonb) from public.segment_slots sl where sl.track_id = t.id),
        (select coalesce(jsonb_agg(tr.transition), '[]'::jsonb) from public.segment_slot_transitions tr
           join public.segment_slots sl on sl.id = tr.from_slot_id where sl.track_id = t.id))
      into v_doc from public.tracks t where t.id = p_item_id;
  end if;
  select x into v_obj from jsonb_path_query(v_doc, 'strict $.** ? (@.type() == "object" && @.file == $f)', jsonb_build_object('f', p_file)) x limit 1;
  return v_obj;
end;
$$;

-- Appelée à la publication, APRÈS l'envoi du nouveau fichier et AVANT l'écriture du morceau (la base porte encore l'ancien).
-- p_new_file peut être une ancienne version de la lignée (retour en arrière). Renvoie { removed: [noms sortis de l'historique] }.
create or replace function public.record_audio_version(p_kind text, p_item_id text, p_old_file text, p_new_file text,
  p_new_name text default null, p_new_size bigint default null, p_old_size bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid := public.audio_history_composer();
  v_track text := case when p_kind = 'track' then p_item_id end;
  v_sfx text := case when p_kind = 'sfx' then p_item_id end;
  v_obj jsonb;
  v_lineage uuid;
  v_removed jsonb;
begin
  if v_owner is null then return jsonb_build_object('removed', '[]'::jsonb); end if;
  if p_kind not in ('track', 'sfx') or coalesce(p_old_file, '') = '' or coalesce(p_new_file, '') = '' or p_old_file = p_new_file then
    return jsonb_build_object('removed', '[]'::jsonb);
  end if;
  if not exists (select 1 from public.tracks where id = v_track and owner_id = v_owner and example_source_id is null)
     and not exists (select 1 from public.sfx_library where id = v_sfx and owner_id = v_owner and example_source_id is null) then
    raise exception 'Non autorisé';
  end if;

  v_obj := public.audio_file_object(p_kind, p_item_id, p_old_file);
  select lineage into v_lineage from public.audio_file_versions
    where track_id is not distinct from v_track and sfx_id is not distinct from v_sfx and file = p_old_file
    order by replaced_at desc nulls first limit 1;
  if v_lineage is null then
    v_lineage := gen_random_uuid();
    insert into public.audio_file_versions (owner_id, track_id, sfx_id, lineage, file) values (v_owner, v_track, v_sfx, v_lineage, p_old_file);
  end if;
  update public.audio_file_versions set
      replaced_at = clock_timestamp(),
      settings = case when v_obj is null then settings else v_obj - array['file', 'transition', 'originalFileName'] end,
      original_name = coalesce(v_obj->>'originalFileName', original_name),
      size_bytes = coalesce(size_bytes, p_old_size)
    where lineage = v_lineage and file = p_old_file;

  update public.audio_file_versions set replaced_at = null, created_at = coalesce(created_at, clock_timestamp())
    where lineage = v_lineage and file = p_new_file;
  if not found then
    insert into public.audio_file_versions (owner_id, track_id, sfx_id, lineage, file, original_name, size_bytes, created_at)
    values (v_owner, v_track, v_sfx, v_lineage, p_new_file, p_new_name, p_new_size, clock_timestamp());
  end if;

  with old as (
    select id from public.audio_file_versions where lineage = v_lineage and replaced_at is not null
    order by replaced_at desc, id desc offset public.audio_history_keep()
  ), del as (delete from public.audio_file_versions v using old where v.id = old.id returning v.file)
  select coalesce(jsonb_agg(file), '[]'::jsonb) into v_removed from del;
  return jsonb_build_object('removed', v_removed);
end;
$$;

-- Toutes les versions d'un morceau ou d'un Sfx (la version en place comprise), les plus récentes d'abord.
create or replace function public.list_audio_versions(p_kind text, p_item_id text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_owner uuid := public.audio_history_composer();
begin
  if v_owner is null then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'lineage', lineage, 'file', file, 'originalName', original_name,
      'settings', settings, 'sizeBytes', size_bytes, 'note', note, 'createdAt', created_at, 'replacedAt', replaced_at)
      order by replaced_at desc nulls first, id desc), '[]'::jsonb)
    from public.audio_file_versions
    where owner_id = v_owner and case when p_kind = 'sfx' then sfx_id = p_item_id else track_id = p_item_id end);
end;
$$;

create or replace function public.set_audio_version_note(p_id bigint, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare v_owner uuid := public.audio_history_composer();
begin
  if v_owner is null then raise exception 'Non autorisé'; end if;
  update public.audio_file_versions set note = nullif(left(btrim(coalesce(p_note, '')), 200), '') where id = p_id and owner_id = v_owner;
  if not found then raise exception 'Version introuvable'; end if;
end;
$$;

create or replace function public.my_audio_history_usage()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_owner uuid := public.audio_history_composer();
begin
  return (select jsonb_build_object('count', count(*), 'bytes', coalesce(sum(size_bytes), 0))
    from public.audio_file_versions where owner_id = v_owner and replaced_at is not null);
end;
$$;

-- Vider l'historique du compte : les anciennes versions quittent la table ; renvoie les fichiers à effacer (l'Edge Function
-- garde ceux dont un fan se sert).
create or replace function public.clear_audio_history()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_owner uuid := public.audio_history_composer(); v_removed jsonb;
begin
  if v_owner is null then raise exception 'Non autorisé'; end if;
  with del as (delete from public.audio_file_versions where owner_id = v_owner and replaced_at is not null returning track_id, sfx_id, file)
  select coalesce(jsonb_agg(jsonb_build_object('path', 'audio/' || coalesce(track_id, 'sfx-' || sfx_id) || '/' || file)), '[]'::jsonb)
    into v_removed from del;
  return jsonb_build_object('removed', v_removed);
end;
$$;

revoke all on function public.audio_history_composer(), public.audio_file_object(text, text, text) from public, anon, authenticated;
revoke all on function public.record_audio_version(text, text, text, text, text, bigint, bigint), public.list_audio_versions(text, text),
  public.set_audio_version_note(bigint, text), public.my_audio_history_usage(), public.clear_audio_history() from public, anon;
grant execute on function public.record_audio_version(text, text, text, text, text, bigint, bigint), public.list_audio_versions(text, text),
  public.set_audio_version_note(bigint, text), public.my_audio_history_usage(), public.clear_audio_history() to authenticated;
