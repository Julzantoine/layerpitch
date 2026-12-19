-- Modifier le titre ou la description d'un Projet : on ne signale que ce qui a VRAIMENT changé, et on dit quoi (19/12).
-- Avant : « Enregistrer » écrivait toujours « a modifié le Projet » sans détail, même quand rien n'avait changé
-- (Alexandre avait enregistré sans rien toucher : la cloche annonçait une modification vide).
-- Maintenant : titre changé → 'project_renamed' (payload.title = nouveau titre) ; description changée → 'project_description_changed' ;
-- rien de changé → aucune écriture, aucune ligne dans le journal, aucune cloche. 'project_updated' reste lisible pour l'ancien journal.
create or replace function public.update_project(p_project_id uuid, p_title text, p_description text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_title text; v_old_desc text; v_title text; v_desc text;
begin
  perform public.assert_project_role(p_project_id);
  select title, description into v_old_title, v_old_desc from public.projects where id = p_project_id;
  v_title := coalesce(nullif(trim(p_title), ''), v_old_title);
  v_desc := coalesce(p_description, v_old_desc);
  if v_title is not distinct from v_old_title and v_desc is not distinct from v_old_desc then return; end if;
  update public.projects set title = v_title, description = v_desc, updated_at = now() where id = p_project_id;
  if v_title is distinct from v_old_title then
    perform public.log_project_activity(p_project_id, 'project_renamed', jsonb_build_object('title', left(v_title, 120)));
  end if;
  if v_desc is distinct from v_old_desc then
    perform public.log_project_activity(p_project_id, 'project_description_changed');
  end if;
end;
$$;
