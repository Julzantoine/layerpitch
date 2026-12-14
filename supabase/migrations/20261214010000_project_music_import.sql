-- LayerPitch — mettre de la musique dans un Projet sans passer par un pack (12/12, demande de Jules-Antoine).
--
-- Onglet Musique d'un Projet : « Ajouter de la musique » =
--   * choisir plusieurs de MES morceaux d'un coup (déjà possible un par un depuis le Moodboard, rien ne change côté serveur) ;
--   * importer les morceaux d'un de MES AdReels (copie au moment du clic, pas de lien vivant : l'AdReel est une vitrine publique,
--     le Projet un espace de travail privé ; rien ne change côté serveur, ce sont mes morceaux) ;
--   * importer les morceaux d'un PACK : c'est la partie serveur de cette migration. Un morceau entre dans le Projet comme objet
--     « morceau » (notes, épingle, sections), un par un.
--
-- Packs dont on peut importer les morceaux (décision du 12/12 : « les trois ») :
--   1. mes propres packs (tous leurs morceaux, même ceux d'un autre compositeur qui y figurent) ;
--   2. un pack déjà partagé ou offert dans CE Projet (project_shared_packs) ;
--   3. un pack acheté (ou offert, ou payé en crédits) par le PROPRIÉTAIRE du Projet : son studio (comptes du studio) ou le
--      compositeur propriétaire.
-- Point 3, règle PROVISOIRE et volontairement prudente : seulement dans les Projets du propriétaire acheteur. Faut-il permettre à
-- un studio d'importer un pack acheté dans le Projet d'un autre (où il est invité) ? Cela dépend des conditions de vente des packs,
-- à éclaircir avant l'ouverture de la vente (décision reportée par Jules-Antoine le 12/12). Élargir = changer
-- project_pack_importable() seulement.
-- Rien de plus n'est montré : un morceau placé dans un pack s'écoute déjà publiquement (can_hear_track, migration 20261112010000).
--
-- Feu vert « project_music_import », admin seulement jusqu'au feu vert ; dans un Projet, il suit aussi le CRÉATEUR du Projet
-- (même règle que project_track_notes). Feu vert fermé : la règle d'ajout d'un morceau reste « mes propres morceaux ».

insert into public.feature_flags (key, description) values
  ('project_music_import', 'Onglet Musique d''un Projet (12/12) — ajouter plusieurs morceaux d''un coup, importer ceux d''un AdReel ou d''un pack (les siens, partagés dans le Projet, ou achetés par le propriétaire du Projet) ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;

-- Ouvert pour l'appelant OU pour le créateur du Projet.
create or replace function public.project_music_import_open(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.feature_released('project_music_import', auth.uid())
      or coalesce((select public.feature_released('project_music_import', p.created_by) from public.projects p where p.id = p_project_id), false);
$$;
revoke execute on function public.project_music_import_open(uuid) from public, anon;
grant execute on function public.project_music_import_open(uuid) to authenticated;

-- D'où vient le droit d'importer les morceaux de ce pack dans ce Projet : 'mine' | 'shared' | 'bought' | null (aucun).
create or replace function public.project_pack_import_source(p_project_id uuid, p_pack_id text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare p record;
begin
  if exists (select 1 from public.packs k where k.id = p_pack_id and k.owner_id = public.current_composer_id()) then return 'mine'; end if;
  if exists (select 1 from public.project_shared_packs s where s.project_id = p_project_id and s.pack_id = p_pack_id) then return 'shared'; end if;
  select owner_kind, owner_studio_id, owner_profile_id into p from public.projects where id = p_project_id;
  if not found then return null; end if;
  if exists (select 1 from public.pack_purchases pp where pp.pack_id = p_pack_id
               and ((p.owner_kind = 'studio' and pp.studio_id in (select sa.profile_id from public.studio_accounts(p.owner_studio_id) sa))
                 or (p.owner_kind = 'composer' and pp.studio_id = p.owner_profile_id))) then
    return 'bought';
  end if;
  return null;
end;
$$;
revoke execute on function public.project_pack_import_source(uuid, text) from public, anon, authenticated;

create or replace function public.project_pack_importable(p_project_id uuid, p_pack_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select public.project_pack_import_source(p_project_id, p_pack_id) is not null $$;
revoke execute on function public.project_pack_importable(uuid, text) from public, anon, authenticated;

-- Packs proposés à l'import dans l'onglet Musique : [{ id, title, source, trackIds (ordre du pack) }]. Vide si feu vert fermé.
create or replace function public.project_importable_packs(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_out jsonb;
begin
  perform public.assert_project_role(p_project_id);
  if not public.project_music_import_open(p_project_id) then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'source', x.source, 'trackIds', x.track_ids)
                            order by case x.source when 'mine' then 0 when 'shared' then 1 else 2 end, lower(x.title)), '[]'::jsonb)
    into v_out
    from (select k.id, k.title, public.project_pack_import_source(p_project_id, k.id) as source,
                 (select coalesce(jsonb_agg(pt.track_id order by pt.position, pt.track_id), '[]'::jsonb) from public.pack_tracks pt where pt.pack_id = k.id) as track_ids
            from public.packs k
           where k.owner_id = public.current_composer_id()
              or k.id in (select s.pack_id from public.project_shared_packs s where s.project_id = p_project_id)
              or k.id in (select pp.pack_id from public.pack_purchases pp)) x -- filtré par la source juste après
   where x.source is not null and jsonb_array_length(x.track_ids) > 0;
  return v_out;
end;
$$;
revoke execute on function public.project_importable_packs(uuid) from public, anon;
grant execute on function public.project_importable_packs(uuid) to authenticated;

-- Même fonction que 20261021060000, seule la clause « morceau » change : ses propres morceaux, ou (feu vert ouvert) un morceau
-- d'un pack importable dans ce Projet.
create or replace function public.check_project_asset(p_project_id uuid, p jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_kind text := p->>'kind';
  v_url text := nullif(trim(coalesce(p->>'url', '')), '');
  v_file uuid := nullif(p->>'fileId', '')::uuid;
  v_track text := nullif(p->>'trackId', '');
  v_pack text := nullif(p->>'packId', '');
  v_album text := nullif(p->>'albumId', '');
  v_montage text := nullif(p->>'montageId', '');
  v_origin text := p->>'origin';
  v_mime text;
begin
  if v_kind not in ('link', 'image', 'audio', 'video', 'file', 'note', 'track', 'pack', 'album', 'montage') then raise exception 'Type d''objet inconnu'; end if;
  if v_kind = 'link' and (v_url is null or v_url !~* '^https?://[^\s/]+\.[^\s]+$') then raise exception 'Lien invalide (http:// ou https://)'; end if;
  -- Un lien YouTube / Vimeo est une vidéo, d'où qu'il vienne (onglet Vidéos, Moodboard, tchat).
  if v_kind = 'link' and public.project_video_url(v_url) then v_kind := 'video'; end if;
  if v_kind = 'video' and v_file is null and not public.project_video_url(v_url) then raise exception 'Lien YouTube ou Vimeo attendu'; end if;
  if v_kind in ('image', 'audio', 'file') or (v_kind = 'video' and v_file is not null) then
    select mime_type into v_mime from public.project_files where id = v_file and project_id = p_project_id;
    if v_mime is null then raise exception 'Fichier introuvable dans ce Projet'; end if;
    if v_kind = 'image' and v_mime not like 'image/%' then raise exception 'Ce fichier n''est pas une image'; end if;
    if v_kind = 'audio' and v_mime not like 'audio/%' then raise exception 'Ce fichier n''est pas un fichier audio'; end if;
    if v_kind = 'video' and v_mime not like 'video/%' then raise exception 'Vidéo introuvable dans ce Projet'; end if;
    v_url := null;
  end if;
  -- Morceau : par son compositeur (coexistence, D35) — le Projet n'en garde qu'un lien. Feu vert project_music_import : aussi un
  -- morceau d'un pack importable dans ce Projet (le sien, partagé dans le Projet, ou acheté par le propriétaire du Projet).
  if v_kind = 'track' and not exists (select 1 from public.tracks t where t.id = v_track and t.owner_id = public.current_composer_id())
     and not (public.project_music_import_open(p_project_id)
              and exists (select 1 from public.pack_tracks pt where pt.track_id = v_track and public.project_pack_importable(p_project_id, pt.pack_id))) then
    raise exception 'Tu ne peux ajouter que tes propres morceaux, ou ceux d''un pack que ce Projet peut utiliser';
  end if;
  -- Pack : son compositeur, ou un pack déjà partagé / offert dans ce Projet.
  if v_kind = 'pack' and not (exists (select 1 from public.packs k where k.id = v_pack and k.owner_id = public.current_composer_id())
                              or exists (select 1 from public.project_shared_packs s where s.project_id = p_project_id and s.pack_id = v_pack)) then
    raise exception 'Tu ne peux ajouter que tes propres packs, ou un pack déjà partagé dans ce Projet';
  end if;
  -- Montage vidéo (versions vidéo, 21/10) : seulement par son auteur ; le Projet n'en garde qu'un lien, toujours à jour.
  if v_kind = 'montage' and not public.video_montage_mine(v_montage) then -- le sien, ou celui de son studio
    raise exception 'Tu ne peux ajouter que tes propres montages vidéo';
  end if;
  -- Album : seulement s'il est rattaché au Projet (par son vendeur, section Musique).
  if v_kind = 'album' and not exists (select 1 from public.project_albums a where a.project_id = p_project_id and a.album_id = v_album) then
    raise exception 'Album non rattaché à ce Projet';
  end if;
  v_origin := case when v_kind in ('track', 'pack', 'album', 'montage') then 'layerpitch'
                   when v_kind in ('link') or (v_kind = 'video' and v_file is null) then 'external'
                   when v_origin in ('external', 'own') then v_origin else 'own' end;
  return jsonb_build_object('kind', v_kind, 'origin', v_origin,
    'url', case when v_kind in ('link', 'video') then v_url end,
    'fileId', case when v_kind in ('image', 'audio', 'file', 'video') then v_file end,
    'trackId', case when v_kind = 'track' then v_track end, 'packId', case when v_kind = 'pack' then v_pack end,
    'albumId', case when v_kind = 'album' then v_album end, 'montageId', case when v_kind = 'montage' then v_montage end);
end;
$$;
