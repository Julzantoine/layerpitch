-- Audit sécurité M2 (27/12, « relecture seulement ») : get_public_video_montage ne rend plus un montage qu'aux endroits où il est
-- vraiment montré, et sans les versions masquées à cet endroit.
--
-- Avant : n'importe qui ayant l'identifiant d'un montage (visible dans le code d'un AdReel public) recevait TOUTES ses versions,
-- y compris celles cochées « masquer » dans le bloc vidéo de l'AdReel (le masquage ne se faisait que dans le navigateur) et celles
-- d'un montage jamais publié.
--
-- Maintenant, la fonction rend :
--   * TOUTES les versions au propriétaire du montage (compositeur, ou membre du studio propriétaire) : Backstage, atelier, aperçu ;
--   * TOUTES les versions aux membres d'un Projet où le montage est déposé (non retiré), à tout le monde si ce Projet est la
--     démo publique (public_demo, projet.html sans compte), et aux visiteurs d'une vitrine qui le montre (la vitrine n'a pas de
--     notion de version masquée) : vitrine publiée pour les joueurs, ou vitrine ouverte avec son jeton secret (p_vitrine_token,
--     posé par vitrine.html dans window.LpVitrineToken et transmis par layerpitch-video-versions.js). Une vitrine en brouillon
--     ne débloque rien : l'identifiant du montage peut se lire ailleurs (dans un AdReel public) ;
--   * sinon, si un AdReel du même propriétaire place ce montage dans un bloc vidéo : les versions non masquées dans AU MOINS un de
--     ces emplacements (hiddenVersions du bloc). Seuls les AdReels du propriétaire comptent (pour un montage de studio : ceux des
--     comptes de l'équipe, studio_accounts) : coller l'identifiant du montage d'un autre dans son propre AdReel ne débloque rien.
--     Un AdReel à mot de passe compte aussi (le lecteur n'y transmet pas le mot de passe ; ses versions non masquées seulement) ;
--   * sinon : rien (null), comme un montage inconnu.
-- Pages publiques : AdReel, vitrine et pack restent lisibles SANS compte, comme avant (règle permanente).
-- La page de relecture ne passe pas par cette fonction (get_video_review, qui cache déjà les brouillons) : inchangée.
-- Non traité (choix du 27/12) : les fichiers vidéo restent dans le stockage public ; une adresse déjà obtenue reste lisible.

-- Nouveau paramètre facultatif : l'ancienne fonction à un seul paramètre est retirée (sinon deux fonctions homonymes, appel ambigu).
-- Les anciens lecteurs (un seul paramètre) continuent de marcher grâce à la valeur par défaut.
drop function if exists public.get_public_video_montage(text);
create function public.get_public_video_montage(p_capture_id text, p_vitrine_token text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_capture public.video_captures;
  v_versions jsonb;
  v_base text;
  v_all boolean := false;
  v_spots jsonb[];      -- un élément par emplacement dans un AdReel du propriétaire : la liste des clés masquées à cet endroit
  v_me uuid := public.current_composer_id();
  v_studio uuid := public.current_studio_id();
begin
  if p_capture_id is null then return null; end if;
  select * into v_capture from public.video_captures where id = p_capture_id;
  if not found then return null; end if;

  -- Propriétaire.
  v_all := (v_me is not null and v_capture.owner_id = v_me) or (v_studio is not null and v_capture.owner_studio_id = v_studio);
  -- Membre d'un Projet où le montage est déposé, ou Projet de démo publique.
  if not v_all then
    v_all := exists (select 1 from public.project_assets x join public.projects pr on pr.id = x.project_id
                     where x.montage_id = p_capture_id and x.retired_at is null
                       and (pr.public_demo or (auth.uid() is not null and public.project_role(x.project_id, auth.uid()) is not null)));
  end if;
  -- Montré dans une vitrine.
  if not v_all then
    v_all := exists (select 1 from public.project_vitrines pv join public.project_assets x
                       on x.project_id = pv.project_id and x.montage_id = p_capture_id and x.retired_at is null
                     where ((pv.published and pv.audience = 'players')
                            or (p_vitrine_token is not null and length(p_vitrine_token) >= 16 and pv.secret_token = p_vitrine_token))
                       and x.id = any(public.vitrine_asset_ids(pv.blocks, pv.logo_asset_id)));
  end if;
  -- Placé dans un bloc vidéo d'un AdReel du propriétaire (ou d'un compte de l'équipe du studio propriétaire).
  if not v_all then
    select array_agg(case when jsonb_typeof(spot->'hiddenVersions') = 'array' then spot->'hiddenVersions' else '[]'::jsonb end) into v_spots
    from public.ad_reels r
    cross join lateral jsonb_path_query(r.blocks, 'lax $.** ? (@.montageId == $id)', jsonb_build_object('id', p_capture_id)) spot
    where (v_capture.owner_id is not null and r.owner_id = v_capture.owner_id)
       or (v_capture.owner_studio_id is not null and r.owner_id in (
             select cp.id from public.studio_accounts(v_capture.owner_studio_id) sa join public.composer_profiles cp on cp.profile_id = sa.profile_id));
    if v_spots is null then return null; end if;
  end if;

  select base || file into v_base from public.composer_videos where id = v_capture.base_video_id;
  select coalesce(jsonb_agg(x.item order by x.ord, x.created_at), '[]'::jsonb) into v_versions
  from (
    select 0 as ord, v_capture.created_at as created_at,
      jsonb_build_object('key', 'original', 'title', null, 'url', cv.base || cv.file, 'kind', case when cv.kind = 'capture_audio' then 'audio' else 'video' end,
        'cues', coalesce(v_capture.last_export_cues, '[]'::jsonb)) as item
    from public.composer_videos cv where cv.id = v_capture.last_export_video_id
    union all
    select 1, ver.created_at,
      jsonb_build_object('key', ver.id, 'title', ver.title, 'url', cv.base || cv.file, 'kind', case when cv.kind = 'capture_audio' then 'audio' else 'video' end,
        'cues', coalesce(ver.last_export_cues, '[]'::jsonb))
    from public.video_capture_versions ver
    join public.composer_videos cv on cv.id = ver.last_export_video_id
    where ver.capture_id = p_capture_id
  ) x
  -- Version gardée si tout est permis, ou si au moins un emplacement ne la masque pas.
  where v_all or exists (select 1 from unnest(v_spots) h where not (h ? (x.item->>'key')));
  return jsonb_build_object('id', v_capture.id, 'title', v_capture.title, 'baseUrl', v_base, 'coverUrl', v_capture.cover_url, 'versions', v_versions);
end;
$$;
grant execute on function public.get_public_video_montage(text, text) to anon, authenticated;

-- Recherche par montage (Projet, vitrine) : sans cet index, chaque lecture parcourait tous les dépôts.
create index if not exists project_assets_montage_idx on public.project_assets(montage_id) where montage_id is not null;
