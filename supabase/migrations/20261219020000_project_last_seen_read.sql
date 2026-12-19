-- Pastille « messages non lus » du tchat replié, par compte (19/12) : lecture de la date de ta dernière visite du Projet
-- (project_reads.last_seen_at, déjà posée par mark_project_seen et partagée entre appareils). Lecture seule, aucune donnée nouvelle.
-- Null = jamais visité depuis cette date (aucune pastille : pas de fausse alerte sur tout l'historique).
create or replace function public.project_last_seen(p_project_id uuid)
returns timestamptz
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_project_role(p_project_id);
  return (select last_seen_at from public.project_reads where profile_id = auth.uid() and project_id = p_project_id);
end;
$$;
revoke execute on function public.project_last_seen(uuid) from public, anon;
grant execute on function public.project_last_seen(uuid) to authenticated;
