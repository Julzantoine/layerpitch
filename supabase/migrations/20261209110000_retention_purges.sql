-- Les durées de conservation annoncées dans la politique de confidentialité, tenues par le code (audit vie privée du 9/12,
-- décision D4 de Jules-Antoine). Effacements automatiques, une fois par jour :
--   0. comptes créés d'office par une invitation et JAMAIS utilisés : 12 mois après la dernière invitation (décision du 10/12).
--      Critères stricts dans unused_invited_accounts() ; au moindre doute, le compte reste.
--   1. demandes d'accès à la bêta : 12 mois après la demande, ou après l'invitation envoyée si elle est plus récente
--      (invited_at est la seule réponse enregistrée en base). Les invitations jamais suivies d'une connexion partent aussi au bout
--      de 12 mois (sinon l'adresse et le message personnel y restaient sans limite) ; tant qu'un compte existe, la sienne reste.
--   2. adresses IP enregistrées après un mot de passe erroné (AdReel privé, lien de relecture) : politique « 30 jours au plus » ;
--      effacées après 1 jour, comme le faisait déjà la purge « au prochain essai raté » (qui ne se déclenchait pas sans nouvel essai).
--      Aucun frein ne regarde au-delà d'un jour.
--   3. statistiques des tutoriels : 13 mois, comme la mesure de la page d'accueil.
-- Rien d'autre n'est touché. NON APPLIQUÉE : à passer à la main, après relecture.

-- Les comptes supprimables. Il faut TOUT : jamais connecté, adresse jamais confirmée, créé il y a plus de 12 mois par une
-- invitation, aucune invitation ni demande d'accès de moins de 12 mois, profil jamais touché, AUCUNE ligne nulle part qui pointe
-- vers lui (toutes les clés étrangères du schéma public vers profiles ou auth.users, lues au moment de l'exécution : une table
-- ajoutée plus tard est prise en compte), et son adresse absente de toute colonne « email » (équipe, projet, droits d'album,
-- contacts...). Seules lignes tolérées : celles que l'invitation crée elle-même (profiles, fan_profiles, invites.user_id).
create or replace function public.unused_invited_accounts()
returns setof uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  u record;
  r record;
  v_used boolean;
begin
  for u in
    select a.id, lower(trim(a.email)) as mail
    from auth.users a
    join public.profiles p on p.id = a.id
    where a.last_sign_in_at is null
      and a.email_confirmed_at is null
      and a.created_at < now() - interval '12 months'
      -- aucun e-mail de connexion ou d'invitation envoyé depuis 12 mois, même sans ligne dans invites (envoi Resend échoué et
      -- lien transmis à la main, invitation d'équipe ou de projet, code de connexion demandé et pas encore saisi)
      and coalesce(a.invited_at, a.created_at) < now() - interval '12 months'
      and coalesce(a.confirmation_sent_at, a.created_at) < now() - interval '12 months'
      and coalesce(a.recovery_sent_at, a.created_at) < now() - interval '12 months'
      and coalesce(trim(a.email), '') <> ''
      and not coalesce(p.suspended, false)
      and not coalesce(p.onboarding_completed, false)
      and p.deletion_requested_at is null
      and p.deleted_at is null
      and exists (select 1 from public.invites i where i.user_id = a.id)
      and not exists (select 1 from public.invites i
                      where (i.user_id = a.id or lower(trim(i.email)) = lower(trim(a.email)))
                        and i.created_at >= now() - interval '12 months')
      and not exists (select 1 from public.access_requests q
                      where lower(trim(q.email)) = lower(trim(a.email))
                        and greatest(q.created_at, coalesce(q.invited_at, q.created_at)) >= now() - interval '12 months')
  loop
    v_used := false;

    for r in
      select c.conrelid::regclass::text as tbl, att.attname as col
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace and n.nspname = 'public'
      join pg_attribute att on att.attrelid = c.conrelid and att.attnum = any (c.conkey)
      where c.contype = 'f'
        and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
        and t.relname not in ('profiles', 'fan_profiles')
        and not (t.relname = 'invites' and att.attname = 'user_id')
    loop
      execute format('select exists (select 1 from %s where %I = $1)', r.tbl, r.col) into v_used using u.id;
      exit when v_used;
    end loop;
    continue when v_used;

    for r in
      select col.table_name as tbl, col.column_name as col
      from information_schema.columns col
      join information_schema.tables t on t.table_schema = col.table_schema and t.table_name = col.table_name and t.table_type = 'BASE TABLE'
      where col.table_schema = 'public'
        and col.column_name like '%email%'
        and col.data_type in ('text', 'character varying', 'USER-DEFINED')
        and col.table_name not in ('invites', 'access_requests')
    loop
      execute format('select exists (select 1 from public.%I where lower(trim(%I::text)) = $1)', r.tbl, r.col) into v_used using u.mail;
      exit when v_used;
    end loop;
    continue when v_used;

    return next u.id;
  end loop;
end;
$$;
revoke all on function public.unused_invited_accounts() from public, anon, authenticated;

create or replace function public.purge_unused_invited_accounts()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_done int := 0;
begin
  for v_id in select * from public.unused_invited_accounts() loop
    -- Un compte qui résiste (contrainte inattendue) reste tel quel, invitation comprise, et n'empêche pas les suivants.
    begin
      -- revérifié sous verrou : la personne a pu se connecter depuis le calcul de la liste
      perform 1 from auth.users where id = v_id and last_sign_in_at is null and email_confirmed_at is null for update;
      if found then
        delete from public.invites where user_id = v_id;
        delete from auth.users where id = v_id; -- emporte profiles et fan_profiles (on delete cascade)
        v_done := v_done + 1;
      end if;
    exception when others then
      raise warning 'compte invité non supprimé (%) : %', v_id, sqlerrm;
    end;
  end loop;
  return v_done;
end;
$$;
revoke all on function public.purge_unused_invited_accounts() from public, anon, authenticated;

create or replace function public.purge_retention_data()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- D'abord les comptes (leur invitation sert à les reconnaître). Un échec ici n'empêche pas les autres purges.
  begin
    perform public.purge_unused_invited_accounts();
  exception when others then
    raise warning 'purge des comptes invités : %', sqlerrm;
  end;

  -- Invitations sans compte (jamais créé, ou supprimé). Tant que le compte existe, son invitation reste : c'est elle qui permet
  -- de le supprimer plus tard, s'il est retenu aujourd'hui (demande récente, rattachement) et reste inutilisé.
  delete from public.invites i
  where i.created_at < now() - interval '12 months'
    and not exists (select 1 from auth.users u where u.id = i.user_id);

  delete from public.access_requests
  where greatest(created_at, coalesce(invited_at, created_at)) < now() - interval '12 months';

  delete from public.ad_reel_access_failures where at < now() - interval '1 day';
  delete from public.review_access_failures where at < now() - interval '1 day';

  delete from public.tutorial_events where created_at < now() - interval '13 months';
end;
$$;
revoke all on function public.purge_retention_data() from public, anon, authenticated;

select cron.schedule('purge-retention-data', '25 3 * * *', 'select public.purge_retention_data();');
