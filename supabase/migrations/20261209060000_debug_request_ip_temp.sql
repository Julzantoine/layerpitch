-- SONDE TEMPORAIRE (9/12, accord de Jules-Antoine via le Coordinateur) : montre à l'appelant ce que la base voit de sa propre
-- adresse. Ne stocke rien. Supprimée juste après par 20261209070000_debug_request_ip_cleanup.sql.
create or replace function public.debug_request_ip()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare h json;
begin
  begin h := current_setting('request.headers', true)::json; exception when others then h := null; end;
  return jsonb_build_object(
    'x_forwarded_for', h->>'x-forwarded-for',
    'cf_connecting_ip', h->>'cf-connecting-ip',
    'x_real_ip', h->>'x-real-ip',
    'x_lp_client_ip', h->>'x-lp-client-ip',
    'x_lp_proxy_key_present', (h->>'x-lp-proxy-key') is not null,
    'request_client_ip', public.request_client_ip());
end;
$$;
grant execute on function public.debug_request_ip() to anon, authenticated;
