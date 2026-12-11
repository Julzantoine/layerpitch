-- LayerPitch — suppression immédiate d'un compte par un admin (11/12, demande de Jules-Antoine : « je peux que suspendre des
-- comptes, pas les supprimer complètement ; pour faire des tests, j'ai besoin de récupérer des adresses emails pour créer de
-- nouveaux comptes »).
--
-- Même chemin que la suppression demandée par le compte lui-même (20260929070000) : on ne fait qu'avancer l'échéance à
-- « maintenant » au lieu de J+30. Ensuite le panneau admin appelle process-account-deletions, qui efface en base ce qui
-- n'est pas vendu, anonymise le reste, efface les fichiers R2 et supprime l'identité de connexion (suppression douce :
-- l'adresse e-mail est libérée et peut resservir pour un nouveau compte).
--
-- Mêmes blocages que la demande normale (dernier admin, studio avec équipe active). Un admin ne peut pas se supprimer
-- lui-même par cette voie. IRRÉVERSIBLE une fois process-account-deletions passé (pas de délai d'annulation).

create or replace function public.admin_schedule_account_deletion(p_profile uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_blockers text[]; v_composer uuid;
begin
  if not public.is_admin() then raise exception 'Non autorisé : réservé aux admins'; end if;
  if p_profile is null then raise exception 'Compte manquant'; end if;
  if p_profile = auth.uid() then raise exception 'Impossible de supprimer son propre compte admin ici'; end if;
  if not exists (select 1 from public.profiles where id = p_profile and deleted_at is null) then raise exception 'Compte introuvable ou déjà supprimé'; end if;
  v_blockers := public.account_deletion_blockers(p_profile);
  if array_length(v_blockers, 1) > 0 then raise exception 'Suppression impossible : %', array_to_string(v_blockers, ', '); end if;
  update public.profiles
    set deletion_requested_at = coalesce(deletion_requested_at, now()), deletion_scheduled_for = now()
    where id = p_profile;
  -- Comme request_account_deletion : les ventes s'arrêtent tout de suite.
  select id into v_composer from public.composer_profiles where profile_id = p_profile;
  update public.albums set buyable = false, updated_at = now() where seller_id = p_profile and buyable;
  if v_composer is not null then update public.packs set buyable = false where owner_id = v_composer and buyable; end if;
end;
$$;
revoke execute on function public.admin_schedule_account_deletion(uuid) from public, anon;
grant execute on function public.admin_schedule_account_deletion(uuid) to authenticated;

-- La liste des comptes du panneau admin n'affiche plus les comptes déjà supprimés (leur identité de connexion survit en
-- « suppression douce » avec une adresse brouillée, ex. « QrzRrya-mfvo7… »).
create or replace function public.admin_list_accounts(p_search text default null)
returns table (
  profile_id uuid,
  email text,
  created_at timestamptz,
  is_composer boolean,
  composer_handle text,
  is_studio boolean,
  is_fan boolean,
  suspended boolean,
  banned_until timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Non autorisé : réservé aux admins';
  end if;

  return query
    select p.id, u.email::text, p.created_at,
      (cp.id is not null), cp.handle,
      (sp.id is not null), (fp.id is not null),
      p.suspended, u.banned_until
    from public.profiles p
    join auth.users u on u.id = p.id
    left join public.composer_profiles cp on cp.profile_id = p.id
    left join public.studio_profiles sp on sp.profile_id = p.id
    left join public.fan_profiles fp on fp.profile_id = p.id
    where p.deleted_at is null
      and (p_search is null or p_search = ''
       or u.email ilike '%' || p_search || '%'
       or cp.handle ilike '%' || p_search || '%')
    order by p.created_at desc
    limit 200;
end;
$$;
grant execute on function public.admin_list_accounts(text) to authenticated;
