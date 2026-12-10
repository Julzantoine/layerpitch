-- Les durées de conservation annoncées dans la politique de confidentialité, tenues par le code (audit vie privée du 9/12,
-- décision D4 de Jules-Antoine). Trois effacements automatiques, une fois par jour :
--   1. demandes d'accès à la bêta : 12 mois après la demande, ou après l'invitation envoyée si elle est plus récente
--      (invited_at est la seule réponse enregistrée en base). Les invitations jamais suivies d'une connexion partent aussi au bout
--      de 12 mois (sinon l'adresse et le message personnel y restaient sans limite) ; celles des personnes venues restent.
--   2. adresses IP enregistrées après un mot de passe erroné (AdReel privé, lien de relecture) : politique « 30 jours au plus » ;
--      effacées après 1 jour, comme le faisait déjà la purge « au prochain essai raté » (qui ne se déclenchait pas sans nouvel essai).
--      Aucun frein ne regarde au-delà d'un jour.
--   3. statistiques des tutoriels : 13 mois, comme la mesure de la page d'accueil.
-- Rien d'autre n'est touché. NON APPLIQUÉE : à passer à la main, après relecture.

create or replace function public.purge_retention_data()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.invites i
  where i.created_at < now() - interval '12 months'
    and not exists (select 1 from public.composer_profiles cp where cp.profile_id = i.user_id)
    and not exists (select 1 from auth.users u where u.id = i.user_id and u.last_sign_in_at is not null);

  delete from public.access_requests
  where greatest(created_at, coalesce(invited_at, created_at)) < now() - interval '12 months';

  delete from public.ad_reel_access_failures where at < now() - interval '1 day';
  delete from public.review_access_failures where at < now() - interval '1 day';

  delete from public.tutorial_events where created_at < now() - interval '13 months';
end;
$$;
revoke all on function public.purge_retention_data() from public, anon, authenticated;

select cron.schedule('purge-retention-data', '25 3 * * *', 'select public.purge_retention_data();');
