-- LayerPitch — Carte de Projet : détecter qu'une autre personne l'a modifiée (audit robustesse, lot 2, I3, 9/12).
--
-- Avant : save_project_map remplaçait toute la carte, « dernier enregistrement gagnant ». Deux personnes sur la même carte (ou le même
-- compte sur deux fenêtres) s'écrasaient sans message : la zone dessinée par l'une disparaissait au premier geste de l'autre.
-- Maintenant : la page renvoie la date de dernière modification qu'elle a lue (p.updatedAt, la colonne updated_at existe déjà et list_project_maps
-- la renvoie déjà). Si la carte a été modifiée depuis, l'enregistrement est refusé (message « map_conflict ») et la page recharge la carte à jour.
--   * Sans p.updatedAt (ancienne page restée ouverte, import, démo) : comportement d'avant, rien ne casse.
--   * La ligne est verrouillée le temps du contrôle : deux enregistrements simultanés ne passent pas tous les deux.
--   * Même contenu déjà en base (réponse perdue d'un enregistrement qui avait réussi) : accepté tel quel, pas de fausse alerte.
--   * La réponse contient maintenant la nouvelle date (updatedAt) pour que la page enchaîne ses enregistrements sans fausse alerte.
-- La date est lue et renvoyée telle quelle (texte ISO, microsecondes comprises) : aucune conversion côté navigateur.

create or replace function public.save_project_map(p_project_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_data jsonb := coalesce(p->'data', '{"nodes":[],"edges":[]}'::jsonb);
  v_title text := left(coalesce(p->>'title', ''), 120);
  v_known timestamptz := nullif(p->>'updatedAt', '')::timestamptz;
  v_current timestamptz;
  v_cur_title text;
  v_cur_data jsonb;
  v_new timestamptz;
begin
  perform public.assert_project_map_access(p_project_id);
  perform public.validate_project_map(p_project_id, v_data);
  if v_id is null then
    if (select count(*) from public.project_maps where project_id = p_project_id) >= 30 then raise exception 'Trente cartes au plus par Projet'; end if;
    insert into public.project_maps (project_id, title, data, created_by) values (p_project_id, v_title, v_data, auth.uid())
      returning id, updated_at into v_id, v_new;
    perform public.log_project_activity(p_project_id, 'map_created', jsonb_build_object('title', v_title));
  else
    select updated_at, title, data into v_current, v_cur_title, v_cur_data from public.project_maps where id = v_id and project_id = p_project_id for update;
    if not found then raise exception 'Carte introuvable'; end if;
    -- Même contenu déjà en base : c'est notre propre enregistrement dont la réponse s'est perdue (réseau coupé), pas celui d'un autre.
    -- On répond comme s'il venait d'être fait, sans rien réécrire.
    if v_known is not null and v_current <> v_known and v_cur_title = v_title and v_cur_data = v_data then
      return jsonb_build_object('id', v_id, 'updatedAt', v_current);
    end if;
    if v_known is not null and v_current <> v_known then
      raise exception 'Cette carte vient d''être modifiée par quelqu''un d''autre (map_conflict)' using hint = 'map_conflict';
    end if;
    update public.project_maps set title = v_title, data = v_data, updated_at = clock_timestamp() where id = v_id returning updated_at into v_new;
  end if;
  return jsonb_build_object('id', v_id, 'updatedAt', v_new);
end;
$$;
grant execute on function public.save_project_map(uuid, jsonb) to authenticated;
