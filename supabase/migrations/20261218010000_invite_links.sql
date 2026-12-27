-- Lot 6 des retours d'Alexandre (17/12) : lien d'invitation au Projet valable 14 jours.
--   * project_members : empreinte SHA-256 du lien (jamais le lien lui-même), date de fin, dernier renvoi par le lien.
--   * invite_link_lookup : lecture du lien, réservée au service (fonction project-invite-link).
--   * feu vert « invite_window » : admin seulement jusqu'à son accord.
-- Décision : la connexion directe par le lien ne vaut que pour une adresse qui ne s'est JAMAIS connectée ET qui n'a rien
-- d'autre en attente (autre Projet, équipe, album, part d'album) : un e-mail transféré ne doit ouvrir que ce Projet-là.

alter table public.project_members
  add column invite_token_hash text,
  add column invite_expires_at timestamptz,
  add column invite_link_sent_at timestamptz;
create unique index project_members_invite_token_idx on public.project_members (invite_token_hash) where invite_token_hash is not null;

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
      and not exists (select 1 from public.project_members o where o.id <> m.id and lower(o.email) = lower(m.email))
      and not exists (select 1 from public.studio_members s where lower(s.email) = lower(m.email))
      and not exists (select 1 from public.album_contributors c where lower(c.email) = lower(m.email))
      and not exists (select 1 from public.album_rights_holders h where lower(h.holder_email) = lower(m.email)))
  from public.project_members m
  join public.projects p on p.id = m.project_id
  left join lateral (select a.id, a.last_sign_in_at from auth.users a where lower(a.email) = lower(m.email) limit 1) u on true
  where m.invite_token_hash = p_hash and m.status = 'invited' and m.invite_expires_at > now();
$$;
revoke execute on function public.invite_link_lookup(text) from public, anon, authenticated;
grant execute on function public.invite_link_lookup(text) to service_role;

insert into public.feature_flags (key, description) values
  ('invite_window', 'Invitations (lot 6, 17/12) — e-mail habillé, lien de 14 jours, fenêtre « Rejoindre le projet », plusieurs adresses dans l''onglet Membres ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;
