-- LayerPitch — audit robustesse, lot 1, relecture du 9/12, défaut 2 (validé par Jules-Antoine le 9/12).
--
-- Le contrôle « onglet périmé » (B1, 23/11) relisait la date de publication puis la comparait dans le navigateur ; la date
-- n'était écrite qu'à la FIN de la publication. Deux trous : (a) deux onglets qui vérifient au même moment passent tous les
-- deux ; (b) une publication qui échoue en route (après des suppressions, par exemple) ne change pas la date, et l'autre
-- onglet peut ensuite enregistrer sa copie ancienne par-dessus.
--
-- claim_my_publication(p_expected, p_new) RÉSERVE la publication au début, en une seule opération : si la date en base est
-- toujours celle du chargement (p_expected), elle devient p_new (la date de cette publication) et la fonction renvoie
-- { ok: true } ; sinon rien ne change et elle renvoie { ok: false, livePublishedAt }. La ligne est verrouillée (for update) :
-- deux appels simultanés sont servis l'un après l'autre, le second voit la date du premier et est refusé.
-- Seul le compositeur connecté est concerné (current_composer_id) ; rien d'autre n'est lu ni écrit.

create or replace function public.claim_my_publication(p_expected bigint, p_new bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid := public.current_composer_id();
  v_live bigint;
begin
  if v_owner is null then
    raise exception 'Non autorisé : aucun profil compositeur associé à ce compte';
  end if;
  if p_new is null then
    raise exception 'Date de publication manquante';
  end if;
  -- Premier enregistrement du compte (aucune ligne de réglages) : la ligne est créée vide pour pouvoir la verrouiller.
  if p_expected is null then
    insert into public.settings (owner_id) values (v_owner) on conflict (owner_id) do nothing;
  end if;
  select published_at into v_live from public.settings where owner_id = v_owner for update;
  if not found or v_live is distinct from p_expected then
    return jsonb_build_object('ok', false, 'livePublishedAt', v_live);
  end if;
  update public.settings set published_at = p_new where owner_id = v_owner;
  return jsonb_build_object('ok', true, 'livePublishedAt', p_new);
end;
$$;

revoke execute on function public.claim_my_publication(bigint, bigint) from public, anon;
grant execute on function public.claim_my_publication(bigint, bigint) to authenticated;
