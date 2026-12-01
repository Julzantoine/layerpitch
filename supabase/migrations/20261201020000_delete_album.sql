-- Supprimer un album (1er décembre 2026, décision de Jules-Antoine : « retirer de la vente » quand des fans l'ont déjà obtenu).
--   - Aucun achat : l'album est supprimé pour de bon (morceaux liés, droits, réglages partent avec lui, en cascade).
--   - Au moins un achat : l'album est ARCHIVÉ (archived_at), retiré de la vente et de la boutique ; les fans qui l'ont obtenu
--     le gardent tel quel (achats, versions, écoute) — la page fan lit les achats, pas la liste du vendeur.
-- Seul le vendeur peut le faire. L'archivage est une colonne : la liste du vendeur (api/albums.js) la masque.

alter table public.albums add column if not exists archived_at timestamptz;
comment on column public.albums.archived_at is 'Album retiré par son vendeur alors que des fans l''avaient obtenu : plus en vente, plus dans sa liste, toujours chez les acheteurs.';

create or replace function public.delete_album(p_album_id text)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.albums where id = p_album_id and seller_id = auth.uid()) then
    raise exception 'Non autorisé : seul le vendeur de l''album peut le supprimer';
  end if;
  if exists (select 1 from public.album_purchases where album_id = p_album_id) then
    update public.albums
       set archived_at = now(), buyable = false, shop_listed = false, updated_at = now()
     where id = p_album_id;
    return 'archived';
  end if;
  delete from public.albums where id = p_album_id;
  return 'deleted';
end;
$$;
revoke execute on function public.delete_album(text) from public, anon;
grant execute on function public.delete_album(text) to authenticated;
