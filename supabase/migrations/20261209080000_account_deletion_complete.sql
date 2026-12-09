-- Suppression de compte : ce que la première version laissait en base (audit vie privée du 9/12, point B1 ; I2 y est rattaché).
--
-- Le compte supprimé reste en « suppression douce » (la ligne profiles survit, anonymisée) : les suppressions en cascade des clés
-- étrangères ne se déclenchent donc jamais. finalize_account_deletion (20260929070000) ne supprimait que les tables qu'elle
-- listait ; il restait, pour un compositeur supprimé : ses envois d'AdReel (nom du destinataire, studio, note), les e-mails de
-- contact de ses AdReels, ses jetons et imports de l'assistant (+ leurs fichiers), ses étiquettes d'annuaire, les adresses IP de
-- ses freins par mot de passe, le journal de son assistant, les liens de relecture de ses morceaux vendus (avec les noms des
-- relecteurs), et des champs du profil (réponses d'accueil, préférences, cadrage de la photo d'annuaire). La demande d'accès
-- faite avec son adresse e-mail n'était pas effacée non plus (I2).
--
-- Même mécanique que 20261006030000 : la fonction publique garde son nom et sa signature (la Edge Function ne change pas) ;
-- elle appelle la version précédente, puis ce complément, dans la même transaction (tout ou rien).
-- Rien n'est supprimé de ce qui est GARDÉ exprès : albums/packs/morceaux vendus, achats, factures, versements, crédits.
-- NON APPLIQUÉE : à passer à la main, après relecture.

alter function public.finalize_account_deletion(uuid) rename to finalize_account_deletion_v2;
revoke execute on function public.finalize_account_deletion_v2(uuid) from public, anon, authenticated, service_role;

create or replace function public.finalize_account_deletion_leftovers(p_profile uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c uuid; v_email text;
begin
  select id into c from public.composer_profiles where profile_id = p_profile;
  -- L'adresse de connexion est encore là : la suppression de l'identité (suppression douce) vient après, côté Edge Function.
  select lower(trim(email)) into v_email from auth.users where id = p_profile;

  if c is not null then
    -- Fichiers déposés par l'assistant d'import et pas encore ajoutés : mis en file pour effacement (seau privé).
    insert into public.account_deletion_files (profile_id, bucket, prefix)
      select distinct p_profile, 'private', f->>'path'
      from public.pending_imports pi, jsonb_array_elements(pi.files) f
      where pi.composer_id = c and jsonb_typeof(pi.files) = 'array' and coalesce(f->>'path', '') <> '' and pi.files_deleted_at is null;
    delete from public.pending_imports where composer_id = c;
    delete from public.assistant_tokens where composer_id = c;
    delete from public.assistant_audit_log where composer_id = c;
    delete from public.adreel_sends where owner_id = c;
    delete from public.ad_reel_contacts where owner_id = c;
    delete from public.ad_reel_access_failures where owner_id = c;
    delete from public.composer_directory_tags where composer_id = c;
    -- Liens de relecture des morceaux (y compris les morceaux vendus, qui restent) : plus de lien public, plus de noms de relecteurs.
    -- Les commentaires, avis et échecs d'accès suivent par cascade.
    delete from public.review_links where track_id in (select id from public.tracks where owner_id = c);
    update public.composer_profiles set directory_photo_frame = null, directory_tags_saved = false where id = c;
  end if;
  update public.profiles set onboarding_profile = null, home_prefs = '{}'::jsonb where id = p_profile;

  -- I2 : la demande d'accès faite avec cette adresse, et les invitations envoyées à cette adresse (l'adresse n'a plus de raison d'être gardée).
  if v_email is not null and v_email <> '' then
    delete from public.invites where lower(trim(email)) = v_email;
    delete from public.access_requests where lower(trim(email)) = v_email;
  end if;
end;
$$;
revoke execute on function public.finalize_account_deletion_leftovers(uuid) from public, anon, authenticated;

create or replace function public.finalize_account_deletion(p_profile uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare r jsonb;
begin
  r := public.finalize_account_deletion_v2(p_profile);   -- vérifie l'échéance et les blocages, lève une erreur sinon
  perform public.finalize_account_deletion_leftovers(p_profile);
  select r || jsonb_build_object('filesQueued', (select count(*) from public.account_deletion_files where profile_id = p_profile and done_at is null)) into r;
  return r;
end;
$$;
revoke execute on function public.finalize_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.finalize_account_deletion(uuid) to service_role;
