-- LayerPitch — audit robustesse, lot 1, I1 (23 novembre 2026) : un fichier son d'un morceau d'exemple n'est jamais effacé.
--
-- Depuis ce lot, le Backstage donne un nom NEUF à chaque fichier envoyé, et l'ancien part dans la file des orphelins, effacé
-- après l'enregistrement s'il n'est plus utilisé dans le catalogue du compositeur. Or les copies des morceaux d'exemple
-- (seed_my_examples, 4/11) n'ont pas de fichiers à elles : elles pointent vers les fichiers de la SOURCE, avec les noms copiés
-- au moment de la copie. Remplacer un fichier d'un morceau source aurait donc effacé un fichier encore lu par toutes les copies
-- déjà faites chez les bêta-testeurs. Désormais l'Edge Function create-media-signed-url (qui appelle cette fonction avant tout
-- effacement audio/…) garde tout fichier d'un morceau ou d'un Sfx qui a au moins une copie d'exemple.

create or replace function public.media_path_kept_for_fans(p_needles text[])
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_path text := p_needles[1];
  v_id text;
begin
  if public.media_path_used_by_versions(p_needles) then return true; end if;
  v_id := substring(v_path from '^audio/sfx-([^/]+)/');
  if v_id is not null then
    if exists (select 1 from public.sfx_library where example_source_id = v_id) then return true; end if;
    return public.sfx_kept_for_fans(v_id);
  end if;
  v_id := substring(v_path from '^audio/([^/]+)/');
  if v_id is not null then
    if exists (select 1 from public.tracks where example_source_id = v_id) then return true; end if;
    return public.track_kept_for_fans(v_id);
  end if;
  return false;
end;
$$;

revoke all on function public.media_path_kept_for_fans(text[]) from public, anon, authenticated;
grant execute on function public.media_path_kept_for_fans(text[]) to service_role;
