-- « Ce que voit ce compte » (19/12) : fiche en lecture seule pour l'admin. Pour un compte donné : qui il est, son palier réel
-- (admin / bêta / essai / enregistré), sa dernière connexion, les feux verts (ouvert à tous ou fermé, et donc visible ou non pour lui)
-- et chaque fonction de la matrice (accordée ou non, et pourquoi). Même calcul que my_entitlements(), mais pour un autre compte et sans
-- l'aperçu admin. Rien n'est écrit ; réservé à is_admin().
create or replace function public.admin_account_view(p_profile_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_admin boolean;
  v_result jsonb;
begin
  if not public.is_admin() then raise exception 'Non autorisé : réservé aux admins'; end if;
  if not exists (select 1 from public.profiles where id = p_profile_id and deleted_at is null) then raise exception 'Compte introuvable'; end if;
  v_admin := exists (select 1 from public.admins a where a.profile_id = p_profile_id);

  select jsonb_build_object(
    'profileId', p.id,
    'email', u.email,
    'createdAt', p.created_at,
    'lastSignInAt', u.last_sign_in_at,
    'suspended', p.suspended,
    'isAdmin', v_admin,
    'betaFullAccess', coalesce((select b.full_access from public.beta_program b limit 1), false),
    'composer', (select jsonb_build_object('handle', cp.handle, 'plan', (select pp.plan from public.profile_plan(p.id, 'composer', false) pp), 'source', (select pp.source from public.profile_plan(p.id, 'composer', false) pp))
                   from public.composer_profiles cp where cp.profile_id = p.id),
    'studio', (select jsonb_build_object('plan', (select pp.plan from public.profile_plan(p.id, 'studio', false) pp), 'source', (select pp.source from public.profile_plan(p.id, 'studio', false) pp))
                 from public.studio_profiles sp where sp.profile_id = p.id),
    'isFan', exists (select 1 from public.fan_profiles fp where fp.profile_id = p.id),
    'flags', (select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'released', f.released, 'description', f.description,
                'visible', (f.released or v_admin)) order by f.released, f.key), '[]'::jsonb) from public.feature_flags f),
    'features', (select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'kind', f.kind, 'valueType', f.value_type, 'description', f.description,
                'plan', e.plan, 'allowed', e.allowed, 'amount', e.amount, 'level', e.level, 'flag', f.flag_key,
                'blockedByFlag', (f.flag_key is not null and not public.feature_released(f.flag_key, p.id))) order by f.kind, f.key), '[]'::jsonb)
                from public.features f
                cross join lateral public.entitlement(p.id, f.key, false) e)
  ) into v_result
  from public.profiles p join auth.users u on u.id = p.id
  where p.id = p_profile_id;
  return v_result;
end;
$$;
revoke execute on function public.admin_account_view(uuid) from public, anon;
grant execute on function public.admin_account_view(uuid) to authenticated;
