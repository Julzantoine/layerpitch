-- Relecture du 18/12 : limite des invitations à un Projet. 30 nouvelles invitations par heure et par personne (journal project_activity,
-- donc une invitation annulée ensuite compte quand même) : une équipe de 15 personnes invitée d'un coup passe deux fois,
-- mais un envoi massif d'e-mails habillés LayerPitch à des adresses libres est arrêté.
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
  if (select count(*) from public.project_activity a where a.actor_id = auth.uid() and a.kind = 'member_invited' and a.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Trop d''invitations en une heure (30 au maximum). Réessaie un peu plus tard.' using hint = 'rate_limit';
  end if;
  insert into public.project_members (project_id, email, invited_by) values (p_project_id, v_email, auth.uid()) returning id into v_id;
  perform public.log_project_activity(p_project_id, 'member_invited', jsonb_build_object('email', v_email));
  return v_id;
end;
$$;

-- Le comptage ci-dessus filtre sur la personne, le type et l'heure : un index évite de balayer tout le journal.
create index if not exists project_activity_actor_kind_idx on public.project_activity (actor_id, kind, created_at desc);
