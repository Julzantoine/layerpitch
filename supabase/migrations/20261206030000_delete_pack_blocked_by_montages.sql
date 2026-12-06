-- LayerPitch — audit robustesse, lot 1, B2 (23 novembre 2026, décision de Jules-Antoine : BLOQUER).
--
-- video_captures.pack_id est en « on delete cascade » : supprimer un pack emportait tous les projets vidéo faits avec lui, et
-- avec eux leurs versions, l'historique d'export, les liens de relecture et les commentaires des clients. Désormais
-- delete_my_pack REFUSE tant qu'un projet vidéo (du compositeur ou d'un studio) utilise ce pack : exception avec
-- hint = 'blocked_montages' et, dans detail, les titres des projets vidéo concernés (cités par le Backstage). Le pack reste en
-- ligne, rien n'est effacé. La clé étrangère reste en cascade : la suppression d'un COMPTE (cascade voulue) n'est pas bloquée.

create or replace function public.delete_my_pack(p_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid := public.current_composer_id();
  v_existing_owner uuid;
  v_montages text;
begin
  if v_owner_id is null then
    raise exception 'Non autorisé : aucun profil compositeur associé à ce compte';
  end if;
  select owner_id into v_existing_owner from public.packs where id = p_id;
  if not found then return; end if;
  if v_existing_owner <> v_owner_id then
    raise exception 'Non autorisé : ce pack appartient à un autre compositeur';
  end if;
  if exists (select 1 from public.pack_purchases where pack_id = p_id) then
    raise exception 'Ce pack a déjà été acheté : il ne peut pas être supprimé.'
      using hint = 'blocked_sold';
  end if;
  select string_agg(t, ', ' order by t) into v_montages
    from (select distinct coalesce(nullif(btrim(title), ''), id) as t from public.video_captures where pack_id = p_id) s;
  if v_montages is not null then
    raise exception 'Ce pack sert à un projet vidéo : il ne peut pas être supprimé.'
      using hint = 'blocked_montages', detail = v_montages;
  end if;
  delete from public.packs where id = p_id and owner_id = v_owner_id;
end;
$$;

revoke execute on function public.delete_my_pack(text) from public, anon;
grant execute on function public.delete_my_pack(text) to authenticated;
