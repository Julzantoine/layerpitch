-- « Fixer en haut » (19/12, retour d'Alexandre) : certaines cartes du Moodboard (général ou d'un niveau) restent en tête de grille,
-- juste après la vignette d'import. Valable pour tout le Projet, ouvert à tout membre, six cartes fixées au plus par Moodboard.
-- fixed_at = date de fixation (null = non fixée) ; l'ordre de fixation donne l'ordre d'affichage.
alter table public.project_moodboard_pins add column if not exists fixed_at timestamptz;
alter table public.project_section_pins add column if not exists fixed_at timestamptz;

-- Fixer / détacher. p_section_id null = Moodboard général du Projet. La carte doit déjà être épinglée dans ce Moodboard.
create or replace function public.set_board_fixed(p_project_id uuid, p_section_id uuid, p_asset_id uuid, p_fixed boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_project uuid := p_project_id; v_count int; v_was timestamptz; v_title text;
begin
  if p_section_id is null then
    perform public.assert_project_role(v_project);
    select fixed_at into v_was from public.project_moodboard_pins where project_id = v_project and asset_id = p_asset_id;
    if not found then raise exception 'Cette carte n''est pas dans le Moodboard'; end if;
    if p_fixed and v_was is null then
      select count(*) into v_count from public.project_moodboard_pins where project_id = v_project and fixed_at is not null;
      if v_count >= 6 then raise exception 'Six cartes fixées au plus : détache-en une d''abord'; end if;
    end if;
    update public.project_moodboard_pins set fixed_at = case when p_fixed then coalesce(fixed_at, now()) else null end
      where project_id = v_project and asset_id = p_asset_id;
  else
    select project_id into v_project from public.project_sections where id = p_section_id;
    if v_project is null or v_project is distinct from p_project_id then raise exception 'Dossier introuvable'; end if;
    perform public.assert_project_sections_access(v_project);
    select fixed_at into v_was from public.project_section_pins where section_id = p_section_id and asset_id = p_asset_id;
    if not found then raise exception 'Cette carte n''est pas dans ce Moodboard'; end if;
    if p_fixed and v_was is null then
      select count(*) into v_count from public.project_section_pins where section_id = p_section_id and fixed_at is not null;
      if v_count >= 6 then raise exception 'Six cartes fixées au plus : détache-en une d''abord'; end if;
    end if;
    update public.project_section_pins set fixed_at = case when p_fixed then coalesce(fixed_at, now()) else null end
      where section_id = p_section_id and asset_id = p_asset_id;
  end if;
  select title into v_title from public.project_assets where id = p_asset_id and project_id = v_project;
  perform public.log_project_activity(v_project, case when p_fixed then 'asset_fixed' else 'asset_unfixed' end, jsonb_build_object('title', coalesce(v_title, ''), 'assetId', p_asset_id));
end;
$$;
revoke execute on function public.set_board_fixed(uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.set_board_fixed(uuid, uuid, uuid, boolean) to authenticated;

-- Cartes fixées du Projet : Moodboard général (sectionId null) et un par dossier, dans l'ordre de fixation.
create or replace function public.list_board_fixed(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_project_role(p_project_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object('sectionId', x.section_id, 'assetId', x.asset_id, 'fixedAt', x.fixed_at) order by x.fixed_at, x.asset_id)
    from (
      select null::uuid as section_id, asset_id, fixed_at from public.project_moodboard_pins where project_id = p_project_id and fixed_at is not null
      union all
      select k.section_id, k.asset_id, k.fixed_at from public.project_section_pins k join public.project_sections s on s.id = k.section_id
        where s.project_id = p_project_id and k.fixed_at is not null
    ) x
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.list_board_fixed(uuid) from public, anon;
grant execute on function public.list_board_fixed(uuid) to authenticated;
