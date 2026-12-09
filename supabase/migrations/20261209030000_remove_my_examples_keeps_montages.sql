-- LayerPitch — audit robustesse, lot 1, relecture du 9/12, défaut 3 (validé par Jules-Antoine le 9/12).
--
-- remove_my_examples (4/11) effaçait le pack d'exemple directement ; video_captures.pack_id étant en cascade, les projets
-- vidéo faits avec ce pack partaient avec lui (versions, liens de relecture, commentaires), alors que delete_my_pack le
-- refuse depuis B2 (20261206030000). Et la date de publication ne changeait pas : un autre onglet ouvert avant le retrait
-- pouvait ensuite tout réécrire, exemples compris.
--
-- Désormais :
--   * un pack d'exemple utilisé par un projet vidéo est GARDÉ, avec ses morceaux et Sfx d'exemple (le projet en a besoin),
--     les Sfx attachés à ces morceaux, et les dossiers « Exemples » qui les contiennent ; il reste un exemple (jamais public) ;
--   * tout le reste est retiré comme avant ;
--   * la date de publication change (comme une publication) : un onglet chargé avant le retrait est bloqué par le contrôle
--     « enregistré ailleurs » au lieu de recréer les exemples.
-- Retour : comptes comme avant + keptPacks (titres des packs gardés, pour le message du Backstage).

create or replace function public.remove_my_examples()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid := public.current_composer_id();
  v_ad int; v_pk int; v_tr int; v_sx int;
  v_kept text[];
  v_kept_titles jsonb;
begin
  if v_owner is null then raise exception 'Non autorisé : aucun profil compositeur associé à ce compte'; end if;
  select coalesce(array_agg(p.id), '{}'), coalesce(jsonb_agg(coalesce(nullif(btrim(p.title), ''), p.id)), '[]'::jsonb)
    into v_kept, v_kept_titles
    from public.packs p
   where p.owner_id = v_owner and p.example_source_id is not null
     and exists (select 1 from public.video_captures v where v.pack_id = p.id);

  delete from public.ad_reels where owner_id = v_owner and example_source_id is not null;
  get diagnostics v_ad = row_count;
  delete from public.packs where owner_id = v_owner and example_source_id is not null and not (id = any(v_kept));
  get diagnostics v_pk = row_count;
  delete from public.tracks t where t.owner_id = v_owner and t.example_source_id is not null
     and not exists (select 1 from public.pack_tracks pt where pt.track_id = t.id and pt.pack_id = any(v_kept));
  get diagnostics v_tr = row_count;
  delete from public.sfx_library s where s.owner_id = v_owner and s.example_source_id is not null
     and not exists (select 1 from public.pack_sfx ps where ps.sfx_id = s.id and ps.pack_id = any(v_kept))
     and not exists (select 1 from public.track_sfx ts join public.tracks t on t.id = ts.track_id
                      where ts.sfx_id = s.id and t.owner_id = v_owner and t.example_source_id is not null);
  get diagnostics v_sx = row_count;
  delete from public.track_folders f where f.owner_id = v_owner and f.example_source_id is not null
     and not exists (select 1 from public.tracks t where t.folder_id = f.id);
  delete from public.sfx_folders f where f.owner_id = v_owner and f.example_source_id is not null
     and not exists (select 1 from public.sfx_library s where s.folder_id = f.id);

  -- Comme une publication : les onglets chargés avant ce retrait ne peuvent plus enregistrer sans recharger.
  insert into public.settings (owner_id, published_at)
  values (v_owner, (extract(epoch from clock_timestamp()) * 1000)::bigint)
  on conflict (owner_id) do update set published_at = excluded.published_at;

  return jsonb_build_object('adReels', v_ad, 'packs', v_pk, 'tracks', v_tr, 'sfx', v_sx, 'keptPacks', v_kept_titles);
end;
$$;
revoke execute on function public.remove_my_examples() from public, anon;
grant execute on function public.remove_my_examples() to authenticated;
