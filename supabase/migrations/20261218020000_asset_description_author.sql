-- LayerPitch — Description d'un fichier épinglé : seul son auteur la modifie (lot 7 des retours Kou de Maître, 17 décembre 2026).
--
-- La « description » d'un objet du Projet est le champ « Commentaire » (project_assets.body), affiché comme sous une vidéo YouTube.
-- Décidé par Jules-Antoine : l'auteur de l'objet seul la modifie (pas de droit particulier pour l'administrateur du Projet).
-- Le titre et la vignette restent réglables par tout membre. Un objet sans auteur (compte supprimé) reste modifiable par les membres.
-- my_project_asset_ids : les objets de ce Projet que j'ai ajoutés, pour n'offrir « Modifier la description » qu'à leur auteur.

create or replace function public.update_project_asset(p_asset_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_project uuid; v_cover uuid; v_author uuid; v_body text;
begin
  select project_id, created_by, body into v_project, v_author, v_body from public.project_assets where id = p_asset_id;
  if v_project is null then raise exception 'Objet introuvable'; end if;
  perform public.assert_project_role(v_project);
  if p ? 'body' and coalesce(p->>'body', '') is distinct from v_body and v_author is not null and v_author <> auth.uid() then
    raise exception 'Seul l''auteur peut modifier la description';
  end if;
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

create or replace function public.my_project_asset_ids(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_project_role(p_project_id);
  return coalesce((select jsonb_agg(x.id) from public.project_assets x where x.project_id = p_project_id and x.created_by = auth.uid()), '[]'::jsonb);
end;
$$;
revoke execute on function public.my_project_asset_ids(uuid) from public, anon;
grant execute on function public.my_project_asset_ids(uuid) to authenticated;
