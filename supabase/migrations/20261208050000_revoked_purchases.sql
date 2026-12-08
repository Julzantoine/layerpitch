-- LayerPitch — achat remboursé ou contesté : accès retiré (audit paiements du 8/12, B4 ; règle validée par Jules-Antoine :
-- l'accès est retiré et la part du vendeur reprise). Le webhook Stripe écrit revoked_at ; l'achat et ses factures restent
-- en base (conservation). Les fonctions ci-dessous sont les définitions en vigueur, avec en plus « revoked_at is null » :
-- elles ignorent un achat retiré pour l'accès, la bibliothèque, le rachat et l'onglet Ventes. Les protections (ne pas
-- supprimer un album ou un pack déjà vendu) comptent toujours ces achats.
-- ORDRE DE MISE EN LIGNE : cette migration AVANT le site (api/*.js lit revoked_at) et AVANT stripe-webhook.
-- Retour arrière : réappliquer les définitions précédentes de ces fonctions (revoked_at peut rester, vide).

alter table public.pack_purchases add column revoked_at timestamptz, add column revoked_reason text check (revoked_reason in ('refund', 'dispute'));
alter table public.album_purchases add column revoked_at timestamptz, add column revoked_reason text check (revoked_reason in ('refund', 'dispute'));
comment on column public.pack_purchases.revoked_at is 'Achat remboursé ou contesté : plus d''accès. Écrit par le webhook Stripe uniquement.';
comment on column public.album_purchases.revoked_at is 'Achat remboursé ou contesté : plus d''accès. Écrit par le webhook Stripe uniquement.';
alter table public.pack_purchases add column revoke_error text;
comment on column public.pack_purchases.revoke_error is 'Reprise de la part du vendeur qui a échoué (somme à régler à la main). Écrit par le webhook.';
alter table public.pack_purchases add column restore_error text, add column reversed_cents int;
comment on column public.pack_purchases.restore_error is 'Reversement après litige gagné qui a échoué (somme due au vendeur). Écrit par le webhook.';
comment on column public.pack_purchases.reversed_cents is 'Somme nette reprise au vendeur : ce qui lui sera rendu si le litige est gagné.';
alter table public.album_payouts add column reversed_cents int;
alter table public.album_payouts drop constraint album_payouts_status_check;
alter table public.album_payouts add constraint album_payouts_status_check check (status in ('pending', 'transferred', 'failed', 'reversed'));

CREATE OR REPLACE FUNCTION public.owns_album(p_album_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from public.album_purchases where buyer_id = auth.uid() and album_id = p_album_id and revoked_at is null);
$function$;

CREATE OR REPLACE FUNCTION public.album_track_visible_to_me(p_album_id text, p_track_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.album_tracks at
    where at.album_id = p_album_id and at.track_id = p_track_id
      and (at.removed_at is null or exists (
        select 1 from public.album_purchases ap
        where ap.buyer_id = auth.uid() and ap.revoked_at is null and ap.album_id = at.album_id and ap.purchased_at < at.removed_at))
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_hear_track(p_track_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid(); v_protected boolean; v_owner uuid;
begin
  select t.protected, t.owner_id into v_protected, v_owner from public.tracks t where t.id = p_track_id;
  if not found then return false; end if;
  if not v_protected then return true; end if;
  if exists (select 1 from public.ad_reel_tracks art join public.ad_reels ar on ar.owner_id = art.owner_id and ar.id = art.ad_reel_id
             where art.track_id = p_track_id and ar.access_mode = 'public') then return true; end if;
  -- Pack (en vente ou non) : la page du pack l'écoute publiquement.
  if exists (select 1 from public.pack_tracks pt where pt.track_id = p_track_id) then return true; end if;
  if exists (select 1 from public.album_tracks at join public.albums a on a.id = at.album_id
             where at.track_id = p_track_id and at.removed_at is null and a.buyable
               and (a.listen_mode = 'all' or (a.listen_mode = 'selected' and at.free_listen))) then return true; end if;
  -- Carte publiée montrée par un AdReel public du compositeur du morceau (5/12).
  if public.map_grants_listen(v_owner, 'track', p_track_id, null) then return true; end if;
  if v_uid is null then return false; end if;
  if v_owner is not null and v_owner = public.current_composer_id() then return true; end if;
  if exists (select 1 from public.album_tracks at join public.albums a on a.id = at.album_id
             where at.track_id = p_track_id and (a.seller_id = v_uid or public.is_album_contributor(a.id))) then return true; end if;
  if exists (select 1 from public.album_purchases ap where ap.buyer_id = v_uid and ap.revoked_at is null and public.album_track_visible_to_me(ap.album_id, p_track_id)) then return true; end if;
  if exists (select 1 from public.pack_tracks pt join public.pack_purchases pp on pp.pack_id = pt.pack_id
             where pt.track_id = p_track_id and pp.revoked_at is null
               and (pp.studio_id = v_uid
                    or pp.studio_id in (select sa.profile_id from public.studio_accounts(public.current_studio_id()) sa))) then return true; end if;
  return false;
end;
$function$;

CREATE OR REPLACE FUNCTION public.can_hear_sfx(p_sfx_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid(); v_protected boolean; v_owner uuid;
begin
  select s.protected, s.owner_id into v_protected, v_owner from public.sfx_library s where s.id = p_sfx_id;
  if not found then return false; end if;
  if not v_protected then return true; end if;
  if exists (select 1 from public.ad_reels r, jsonb_array_elements(r.blocks) b
             where r.access_mode = 'public' and b->>'type' = 'sfx' and jsonb_typeof(b->'sfxIds') = 'array' and (b->'sfxIds') ? p_sfx_id) then return true; end if;
  if exists (select 1 from public.pack_sfx ps join public.packs p on p.id = ps.pack_id where ps.sfx_id = p_sfx_id and p.buyable) then return true; end if;
  if public.map_grants_listen(v_owner, 'sfx', p_sfx_id, null) then return true; end if;
  if v_uid is null then
    return exists (select 1 from public.track_sfx ts where ts.sfx_id = p_sfx_id and public.can_hear_track(ts.track_id));
  end if;
  if v_owner is not null and v_owner = public.current_composer_id() then return true; end if;
  if exists (select 1 from public.pack_sfx ps join public.pack_purchases pp on pp.pack_id = ps.pack_id
             where ps.sfx_id = p_sfx_id and pp.revoked_at is null
               and (pp.studio_id = v_uid or pp.studio_id in (select sa.profile_id from public.studio_accounts(public.current_studio_id()) sa))) then return true; end if;
  return exists (select 1 from public.track_sfx ts where ts.sfx_id = p_sfx_id and public.can_hear_track(ts.track_id));
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_owned_assets()
 RETURNS TABLE(kind text, id text, title text, pack_id text, pack_title text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with team as (
    select a.profile_id from public.studio_accounts(public.account_studio_id(auth.uid())) a
    union select auth.uid()
  ),
  bought as (select distinct pp.pack_id from public.pack_purchases pp where pp.revoked_at is null and pp.studio_id in (select profile_id from team))
  select 'track', t.id, t.title, b.pack_id, pk.title
  from bought b join public.pack_tracks pt on pt.pack_id = b.pack_id join public.tracks t on t.id = pt.track_id
  join public.packs pk on pk.id = b.pack_id
  union all
  select 'sfx', s.id, s.title, b.pack_id, pk.title
  from bought b join public.pack_sfx ps on ps.pack_id = b.pack_id join public.sfx_library s on s.id = ps.sfx_id
  join public.packs pk on pk.id = b.pack_id
  order by 5, 3;
$function$;

CREATE OR REPLACE FUNCTION public.my_team_purchases()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with team as (
    select a.profile_id from public.studio_accounts(public.account_studio_id(auth.uid())) a
    union select auth.uid()
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'purchaseId', pp.id, 'packId', pp.pack_id, 'purchasedAt', pp.purchased_at, 'pricePaid', pp.price_paid,
    'boughtBy', (select u.email from auth.users u where u.id = pp.studio_id), 'mine', pp.studio_id = auth.uid(),
    'pack', jsonb_build_object('id', pk.id, 'title', pk.title, 'illustration', pk.illustration)
  ) order by pp.purchased_at desc), '[]'::jsonb)
  from public.pack_purchases pp join public.packs pk on pk.id = pp.pack_id
  where auth.uid() is not null and pp.revoked_at is null and pp.studio_id in (select profile_id from team);
$function$;

CREATE OR REPLACE FUNCTION public.team_owns_pack(p_pack_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from public.my_owned_assets() o where o.pack_id = p_pack_id)
      or exists (select 1 from public.pack_purchases pp where pp.pack_id = p_pack_id and pp.revoked_at is null and pp.studio_id = auth.uid());
$function$;

CREATE OR REPLACE FUNCTION public.share_pack_in_project(p_project_id uuid, p_pack_id text, p_mode text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p record; v_beneficiary uuid;
begin
  perform public.assert_project_role(p_project_id);
  if p_mode not in ('share', 'offer') then raise exception 'Mode attendu : share ou offer'; end if;
  if not exists (select 1 from public.packs where id = p_pack_id and owner_id = public.current_composer_id()) then
    raise exception 'Tu ne peux amener que tes propres packs';
  end if;
  select * into p from public.projects where id = p_project_id;
  if p_mode = 'offer' then
    -- Offert au STUDIO propriétaire du Projet : acquis par le studio (compte propriétaire), pas par une personne.
    if p.owner_kind <> 'studio' then raise exception 'On n''offre un pack qu''au studio propriétaire d''un Projet'; end if;
    select profile_id into v_beneficiary from public.studio_profiles where id = p.owner_studio_id;
    if not exists (select 1 from public.pack_purchases where studio_id = v_beneficiary and pack_id = p_pack_id and revoked_at is null) then
      insert into public.pack_purchases (studio_id, pack_id, price_paid, source) values (v_beneficiary, p_pack_id, 0, 'gift');
    end if;
  end if;
  insert into public.project_shared_packs (project_id, pack_id, shared_by, mode) values (p_project_id, p_pack_id, auth.uid(), p_mode)
  on conflict (project_id, pack_id) do update set mode = case when public.project_shared_packs.mode = 'offer' then 'offer' else excluded.mode end;
  perform public.log_project_activity(p_project_id, case p_mode when 'offer' then 'pack_offered' else 'pack_shared' end,
    jsonb_build_object('packId', p_pack_id, 'title', (select title from public.packs where id = p_pack_id)));
end;
$function$;

CREATE OR REPLACE FUNCTION public.take_pack_with_credits(p_pack_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_studio uuid := public.account_studio_id(auth.uid());
  v_ent record;
  k record;
  v_balance int;
  v_purchase uuid;
  v_rate numeric;
  v_gross int;
begin
  if v_studio is null then raise exception 'Il faut un espace studio pour utiliser des crédits'; end if;
  select * into v_ent from public.entitlement(auth.uid(), 'monthly_credits', false);
  if not coalesce(v_ent.allowed, false) then raise exception 'Les crédits ne sont pas inclus dans ton palier' using hint = 'plan'; end if;
  select * into k from public.packs where id = p_pack_id;
  if not found or k.subscriber_credits is null or not k.buyable then raise exception 'Ce pack n''est pas dans le catalogue abonnés'; end if;
  if exists (select 1 from public.my_owned_assets() o where o.pack_id = p_pack_id)
     or exists (select 1 from public.pack_purchases pp where pp.pack_id = p_pack_id and pp.revoked_at is null and pp.studio_id in (select profile_id from public.studio_accounts(v_studio))) then
    raise exception 'Ce pack est déjà dans la bibliothèque de ton studio';
  end if;
  perform pg_advisory_xact_lock(hashtext('studio-credits:' || v_studio::text)); -- deux prises simultanées ne passent pas sous le solde
  v_balance := public.studio_credit_balance(v_studio);
  if v_balance < k.subscriber_credits then
    raise exception 'Crédits insuffisants : % disponible(s), % nécessaire(s)', v_balance, k.subscriber_credits using hint = 'balance';
  end if;
  insert into public.pack_purchases (studio_id, pack_id, price_paid, source) values (auth.uid(), p_pack_id, 0, 'credits') returning id into v_purchase;
  insert into public.studio_credit_ledger (studio_id, delta, reason, pack_id, pack_purchase_id, actor_id)
  values (v_studio, -k.subscriber_credits, 'download', p_pack_id, v_purchase, auth.uid());
  -- Compositeur payé comme une vente : valeur du niveau moins la commission de SON palier (sans aperçu admin).
  select e.amount into v_rate from public.composer_profiles cp cross join lateral public.entitlement(cp.profile_id, 'commission_rate', false) e where cp.id = k.owner_id;
  v_gross := k.subscriber_credits * 1000;
  insert into public.credit_payouts (pack_purchase_id, composer_id, credits, gross_cents, commission_rate, amount_cents)
  values (v_purchase, k.owner_id, k.subscriber_credits, v_gross, coalesce(v_rate, 0), v_gross - round(v_gross * coalesce(v_rate, 0))::int);
  return jsonb_build_object('ok', true, 'balance', v_balance - k.subscriber_credits, 'purchaseId', v_purchase);
end;
$function$;

CREATE OR REPLACE FUNCTION public.claim_test_album(p_album_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_buyer uuid := auth.uid();
  v_buyable boolean;
begin
  if v_buyer is null then
    raise exception 'Non autorisé : connexion requise';
  end if;
  -- VERROU BÊTA, jumeau de celui d'upsert_album : réservé aux admins (à retirer au même moment).
  if not public.is_admin() then
    raise exception 'Non autorisé : la fonction album est réservée aux administrateurs pendant la bêta';
  end if;
  if not coalesce((select test_purchases_enabled from public.platform_flags where id), false) then
    raise exception 'Les achats de test ne sont plus disponibles';
  end if;

  select buyable into v_buyable from public.albums where id = p_album_id;
  if not found then raise exception 'Album introuvable'; end if;
  if not v_buyable then raise exception 'Cet album n''est pas en vente'; end if;

  if exists (select 1 from public.album_purchases where buyer_id = v_buyer and album_id = p_album_id and revoked_at is null) then
    return jsonb_build_object('ok', true, 'albumId', p_album_id, 'alreadyOwned', true);
  end if;

  insert into public.album_purchases (buyer_id, album_id, price_paid, is_test)
  values (v_buyer, p_album_id, 0, true);

  return jsonb_build_object('ok', true, 'albumId', p_album_id, 'alreadyOwned', false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_sales(p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid(); v_composer uuid; v_rows jsonb; v_open boolean;
begin
  if v_uid is null then raise exception 'Non autorisé : connexion requise'; end if;
  v_open := public.feature_released('sales_tab', v_uid);
  if not v_open then return jsonb_build_object('open', false); end if;
  select id into v_composer from public.composer_profiles where profile_id = v_uid;
  select coalesce(jsonb_agg(r order by d desc), '[]'::jsonb) into v_rows from (
    select d, r from (
    select pp.purchased_at as d, jsonb_build_object('kind', 'pack', 'title', k.title, 'purchasedAt', pp.purchased_at, 'grossCents', round(coalesce(pp.price_paid, 0) * 100)::int,
             'shareCents', cp.amount_cents, 'status', coalesce(cp.status, 'paid'), 'isTest', false,
             'invoice', (select i.invoice_number from public.invoices i where i.purchase_id = pp.id and i.composer_id = v_composer limit 1), 'source', pp.source) r
    from public.pack_purchases pp join public.packs k on k.id = pp.pack_id
    left join public.credit_payouts cp on cp.pack_purchase_id = pp.id
    where k.owner_id = v_composer and pp.revoked_at is null and pp.studio_id <> v_uid
    union all
    select ap.purchased_at as d, jsonb_build_object('kind', 'album', 'title', a.title, 'purchasedAt', ap.purchased_at, 'grossCents', round(coalesce(ap.price_paid, 0) * 100)::int,
             'shareCents', (select sum(p.amount_cents)::int from public.album_payouts p where p.album_purchase_id = ap.id and p.beneficiary_profile_id = v_uid),
             'status', coalesce((select min(p.status) from public.album_payouts p where p.album_purchase_id = ap.id and p.beneficiary_profile_id = v_uid), case when ap.is_test then 'test' else 'pending' end),
             'isTest', ap.is_test,
             'invoice', (select i.invoice_number from public.invoices i where i.album_purchase_id = ap.id and i.beneficiary_profile_id = v_uid limit 1), 'source', 'album')
    from public.album_purchases ap join public.albums a on a.id = ap.album_id
    where ap.revoked_at is null and (a.seller_id = v_uid or exists (select 1 from public.album_payouts p where p.album_purchase_id = ap.id and p.beneficiary_profile_id = v_uid))
    ) u order by d desc limit least(greatest(coalesce(p_limit, 200), 1), 500)) s;
  return jsonb_build_object('open', true, 'rows', v_rows,
    'totals', jsonb_build_object(
      'count', (select count(*) from jsonb_array_elements(v_rows) e where not (e->>'isTest')::boolean),
      'grossCents', coalesce((select sum((e->>'grossCents')::int) from jsonb_array_elements(v_rows) e where not (e->>'isTest')::boolean), 0),
      'shareCents', coalesce((select sum((e->>'shareCents')::int) from jsonb_array_elements(v_rows) e where not (e->>'isTest')::boolean and e->>'shareCents' is not null), 0)));
end;
$function$;
