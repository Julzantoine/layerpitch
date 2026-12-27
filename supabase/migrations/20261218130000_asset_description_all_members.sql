-- LayerPitch — Description d'un objet épinglé : tout membre du Projet peut la modifier (18 décembre 2026).
--
-- Remplace la règle du 17/12 (migration 20261218020000 : seul l'auteur modifiait la description) à la demande de Jules-Antoine :
-- « tous les membres ». Le contrôle d'auteur est retiré de update_project_asset ; le reste est inchangé
-- (rôle dans le Projet exigé, titre, vignette, image de vignette du même Projet).
-- my_project_asset_ids reste en place (inoffensive), mais l'interface ne s'en sert plus pour la description.

create or replace function public.update_project_asset(p_asset_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_project uuid; v_cover uuid;
begin
  select project_id into v_project from public.project_assets where id = p_asset_id;
  if v_project is null then raise exception 'Objet introuvable'; end if;
  perform public.assert_project_role(v_project);
  if p ? 'coverFileId' and nullif(p->>'coverFileId', '') is not null then
    v_cover := (p->>'coverFileId')::uuid;
    if not exists (select 1 from public.project_files where id = v_cover and project_id = v_project and status = 'ready') then
      raise exception 'Image de vignette introuvable dans ce Projet';
    end if;
  end if;
  update public.project_assets set
    title = case when p ? 'title' then left(coalesce(p->>'title', ''), 300) else title end,
    body = case when p ? 'body' then coalesce(p->>'body', '') else body end,
    cover_file_id = case when p ? 'coverFileId' then v_cover else cover_file_id end,
    updated_at = now()
  where id = p_asset_id;
  update public.projects set updated_at = now() where id = v_project;
end;
$$;
