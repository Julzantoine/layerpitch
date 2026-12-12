-- Notes de morceau dans un Projet : l'e-mail récapitulatif part du SERVEUR, plus du navigateur (décision du 12/12).
-- Avant (20261211070000) : la première note partait tout de suite par e-mail, puis au plus un e-mail toutes les 10 minutes, et
-- tout ce qui attendait partait quand l'auteur quittait la page : plusieurs e-mails pour quelqu'un qui annote en plusieurs fois,
-- un par auteur quand plusieurs personnes annotent. Jules-Antoine préfère un e-mail en retard à plusieurs e-mails.
-- Maintenant (choix du 12/12 : deux envois fixes par jour, 8 h et 13 h, heure de Paris) :
--   * à 8 h et à 13 h (heure de Paris, été comme hiver), chaque destinataire reçoit UN seul e-mail par Projet, qui regroupe
--     toutes les notes arrivées depuis l'envoi précédent, quel que soit le nombre d'auteurs ; rien de neuf, aucun e-mail ;
--   * une note vue dans le Projet avant l'envoi ne part jamais (inchangé) ;
--   * la tâche project-notes-digest (pg_cron, à chaque heure pile) ne fait rien en dehors de 8 h et 13 h à Paris, et
--     n'appelle project-notify que s'il y a quelque chose à envoyer. Elle passe la clé service_role (pour la passerelle,
--     verify_jwt) et le secret cron_secret du coffre, comme la suppression de comptes.
-- L'ancienne fonction claim_project_note_emails (appelée depuis le navigateur via project-notify, action recap) disparaît.

drop function if exists public.claim_project_note_emails(uuid, uuid, boolean);

-- Notes en attente d'e-mail pour un destinataire encore membre du Projet.
create or replace function public.project_note_digest_due()
returns table (profile_id uuid, project_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select n.profile_id, n.project_id
    from public.project_notifications n
   where n.kind = 'annotation' and n.read_at is null and n.emailed_at is null
     and coalesce((n.payload->>'recap')::boolean, false) and n.created_at > now() - interval '7 days'
     and public.project_role(n.project_id, n.profile_id) is not null
   group by n.profile_id, n.project_id;
$$;

-- Vrai à 8 h et à 13 h, heure de Paris (le passage à l'heure d'été et d'hiver est suivi).
create or replace function public.project_note_digest_hour(p_at timestamptz)
returns boolean
language sql
immutable
as $$
  select extract(hour from p_at at time zone 'Europe/Paris') in (8, 13);
$$;

-- Prend (marque emailed_at) tout ce qui est dû et le renvoie groupé : un élément par destinataire et par Projet.
create or replace function public.claim_due_project_note_emails()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_result jsonb;
begin
  with due as (select * from public.project_note_digest_due()),
  taken as (
    update public.project_notifications n set emailed_at = now()
      from due d
     where n.profile_id = d.profile_id and n.project_id = d.project_id
       and n.kind = 'annotation' and n.read_at is null and n.emailed_at is null
       and coalesce((n.payload->>'recap')::boolean, false) and n.created_at > now() - interval '7 days'
    returning n.id, n.profile_id, n.project_id, n.payload, n.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('profileId', g.profile_id, 'lang', (select lang from public.profiles where id = g.profile_id),
      'projectId', g.project_id, 'projectTitle', (select title from public.projects where id = g.project_id), 'notices', g.notices)), '[]'::jsonb)
    into v_result
    from (select profile_id, project_id, jsonb_agg(jsonb_build_object('id', id, 'authorEmail', payload->>'authorEmail', 'excerpt', payload->>'excerpt',
            'atSeconds', payload->'atSeconds', 'atPart', payload->>'atPart', 'onYourTrack', coalesce((payload->>'onYourTrack')::boolean, false))
            order by created_at) as notices
            from taken group by profile_id, project_id) g;
  return v_result;
end;
$$;

-- Appelée par pg_cron à chaque heure pile : rien hors 8 h et 13 h à Paris ; un appel à project-notify seulement s'il y a des e-mails dus.
create or replace function public.project_note_digest_tick()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.project_note_digest_hour(now()) then return; end if;
  if not exists (select 1 from public.project_note_digest_due()) then return; end if;
  perform net.http_post(
    url := 'https://ypygllyjfynrnvapufow.supabase.co/functions/v1/project-notify',
    body := jsonb_build_object('action', 'recap-due'),
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer ' || coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'), ''),
      'x-cron-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'), '')),
    timeout_milliseconds := 30000);
end;
$$;

revoke all on function public.project_note_digest_due(), public.claim_due_project_note_emails(), public.project_note_digest_tick() from public, anon, authenticated;
grant execute on function public.claim_due_project_note_emails() to service_role;

select cron.schedule('project-notes-digest', '0 * * * *', 'select public.project_note_digest_tick();');
