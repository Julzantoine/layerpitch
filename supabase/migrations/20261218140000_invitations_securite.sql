-- Lot R1 de la relecture du 18/12 : sécurité des invitations à un Projet.
--  (1) Limite d'envois par personne dans un registre qui survit à la suppression du Projet (l'ancien comptage lisait le journal
--      du Projet, effacé avec lui) ; les renvois y sont comptés ; le renvoi est réservé (une par minute, atomique) AVANT l'envoi.
--  (2) La connexion directe par le lien ne vaut que pour une adresse sans compte, ou dont le compte n'a ni mot de passe ni adresse
--      confirmée (un tiers peut créer d'avance un compte avec l'adresse d'une autre personne).
--  (3) activity_payload : le nom d'une personne n'est montré que si son adresse correspond à un membre actif de CE Projet.
-- Rejouable : tout est « if not exists » / « or replace ».

-- ---- (1) Registre ----
create table if not exists public.invite_send_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('new', 'resend')),
  created_at timestamptz not null default now()
);
create index if not exists invite_send_log_actor_idx on public.invite_send_log (actor_id, created_at desc);
alter table public.invite_send_log enable row level security;
revoke all on public.invite_send_log from public, anon, authenticated;

alter table public.project_members add column if not exists invite_claim_at timestamptz;
alter table public.project_members add column if not exists invite_sends int not null default 0;
-- Invitations déjà envoyées avant cette migration : leur prochain envoi est un renvoi (compté).
update public.project_members set invite_sends = 1 where status = 'invited' and invite_sends = 0 and (invite_token_hash is not null or invite_expires_at is not null);

create or replace function public.invite_quota_take(p_kind text) returns void
language plpgsql security definer set search_path = public
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Non authentifié'; end if;
  -- Verrou par personne : deux envois simultanés ne passent pas tous les deux sous la limite.
  perform pg_advisory_xact_lock(hashtextextended('invite_send_log:' || v_me::text, 0));
  if p_kind = 'new' and (select count(*) from public.invite_send_log where actor_id = v_me and kind = 'new' and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Trop d''invitations en une heure (30 au maximum). Réessaie un peu plus tard. [invite_limit]' using hint = 'rate_limit';
  end if;
  if (select count(*) from public.invite_send_log where actor_id = v_me and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Trop d''invitations en une heure (30 au maximum). Réessaie un peu plus tard. [invite_limit]' using hint = 'rate_limit';
  end if;
  insert into public.invite_send_log (actor_id, kind) values (v_me, p_kind);
end;
$$;
revoke execute on function public.invite_quota_take(text) from public, anon, authenticated;

create or replace function public.invite_project_member(p_project_id uuid, p_email text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v_email text := lower(trim(coalesce(p_email, ''))); v_id uuid;
begin
  perform public.assert_project_role(p_project_id, true);
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Adresse e-mail invalide'; end if;
  if exists (select 1 from public.project_members where project_id = p_project_id and lower(email) = v_email) then
    raise exception 'Cette personne est déjà invitée';
  end if;
  perform public.invite_quota_take('new');
  insert into public.project_members (project_id, email, invited_by) values (p_project_id, v_email, auth.uid()) returning id into v_id;
  perform public.log_project_activity(p_project_id, 'member_invited', jsonb_build_object('email', v_email));
  return v_id;
end;
$$;

-- Appelée par project-notify (avec le jeton de la personne) AVANT chaque e-mail d'invitation : droits, un envoi par minute et par
-- invitation (réservation atomique), et, pour un renvoi, comptage dans le registre.
create or replace function public.invite_send_begin(p_member_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
declare m record;
begin
  select * into m from public.project_members where id = p_member_id and status = 'invited';
  if not found then raise exception 'Invitation introuvable.'; end if;
  perform public.assert_project_role(m.project_id, true);
  update public.project_members set invite_claim_at = now()
   where id = p_member_id and (invite_claim_at is null or invite_claim_at < now() - interval '60 seconds');
  if not found then raise exception 'Invitation déjà envoyée à l''instant : attends une minute avant de la renvoyer.' using hint = 'wait'; end if;
  if m.invite_sends > 0 then perform public.invite_quota_take('resend'); end if;
end;
$$;
revoke execute on function public.invite_send_begin(uuid) from public, anon;
grant execute on function public.invite_send_begin(uuid) to authenticated;

create or replace function public.invite_send_done(p_member_id uuid) returns void
language sql security definer set search_path = public
as $$ update public.project_members set invite_sends = invite_sends + 1 where id = p_member_id $$;
revoke execute on function public.invite_send_done(uuid) from public, anon, authenticated;
grant execute on function public.invite_send_done(uuid) to service_role;

-- Une réservation dont l'e-mail n'est pas parti est rendue (un nouvel essai immédiat reste possible).
create or replace function public.invite_send_failed(p_member_id uuid) returns void
language sql security definer set search_path = public
as $$ update public.project_members set invite_claim_at = null where id = p_member_id $$;
revoke execute on function public.invite_send_failed(uuid) from public, anon, authenticated;
grant execute on function public.invite_send_failed(uuid) to service_role;

-- ---- (2) Connexion directe ----
create or replace function public.invite_link_lookup(p_hash text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'memberId', m.id, 'projectId', p.id, 'projectTitle', p.title, 'email', lower(m.email),
    'inviterName', (select pr.display_name from public.profiles pr where pr.id = m.invited_by),
    'name', (select pr.display_name from public.profiles pr where pr.id = u.id),
    'role', (select pr.arrival_role from public.profiles pr where pr.id = u.id),
    'direct', u.last_sign_in_at is null
      and coalesce(u.encrypted_password, '') = ''
      and u.email_confirmed_at is null
      and not exists (select 1 from public.project_members o where o.id <> m.id and lower(o.email) = lower(m.email))
      and not exists (select 1 from public.studio_members s where lower(s.email) = lower(m.email))
      and not exists (select 1 from public.album_contributors c where lower(c.email) = lower(m.email))
      and not exists (select 1 from public.album_rights_holders h where lower(h.holder_email) = lower(m.email)))
  from public.project_members m
  join public.projects p on p.id = m.project_id
  left join lateral (select a.id, a.last_sign_in_at, a.encrypted_password, a.email_confirmed_at from auth.users a where lower(a.email) = lower(m.email) limit 1) u on true
  where m.invite_token_hash = p_hash and m.status = 'invited' and m.invite_expires_at > now();
$$;
revoke execute on function public.invite_link_lookup(text) from public, anon, authenticated;
grant execute on function public.invite_link_lookup(text) to service_role;

-- ---- (3) Nom affiché seulement pour un membre actif de CE Projet ----
create or replace function public.activity_payload(p_kind text, p_payload jsonb, p_actor uuid, p_project uuid) returns jsonb
language sql stable security definer set search_path = public
as $$
  select case when p_payload ? 'email' then
    (p_payload - 'email') || jsonb_strip_nulls(jsonb_build_object('title', coalesce(
      (select public.person_name(m.profile_id) from public.project_members m
        where m.project_id = p_project and m.status = 'active' and m.profile_id is not null and lower(m.email) = lower(p_payload->>'email') limit 1),
      case when p_kind in ('member_invited', 'member_removed') and p_actor = auth.uid() then p_payload->>'email' end)))
  else p_payload end
$$;
revoke execute on function public.activity_payload(text, jsonb, uuid, uuid) from public, anon, authenticated;

-- Les fonctions qui appelaient l'ancienne version passent le Projet. Réécriture à partir de leur définition courante.
do $do$
declare r record; d text; n int := 0;
begin
  for r in select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'public' and p.prosrc like '%activity_payload(a.kind, a.payload, a.actor_id)%' loop
    d := replace(pg_get_functiondef(r.oid), 'activity_payload(a.kind, a.payload, a.actor_id)', 'activity_payload(a.kind, a.payload, a.actor_id, a.project_id)');
    execute d;
    n := n + 1;
  end loop;
  if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname <> 'activity_payload'
               and p.prosrc ~ 'activity_payload\s*\(\s*[^,()]+,\s*[^,()]+,\s*[^,()]+\)') then
    raise exception 'activity_payload : un appel à trois arguments subsiste';
  end if;
end
$do$;
drop function if exists public.activity_payload(text, jsonb, uuid);
