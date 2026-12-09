-- Sécurité (relecture du 08/12 des correctifs de l'audit du 16/11, défaut 1) : le frein par visiteur des liens privés et de
-- relecture (migration 20261123020000) voyait l'adresse de la FONCTION SERVEUR quand l'appel venait de track-audio-url
-- (écoute des morceaux et Sfx protégés) : tous les visiteurs partageaient alors un seul compteur, et dix faux secrets
-- envoyés à track-audio-url coupaient l'écoute de l'AdReel privé ou de la relecture pour tout le monde.
--
-- Désormais une fonction serveur peut transmettre l'adresse du visiteur dans l'en-tête x-lp-client-ip, accompagnée de
-- x-lp-proxy-key. Cette clé est tirée au hasard ici, gardée dans une table que seule la clé de service lit : un visiteur
-- qui appelle la base directement ne peut pas l'avoir, donc ne peut pas choisir l'adresse comptée. Sans clé valide :
-- même règle qu'avant (dernier segment de x-forwarded-for).

create table if not exists public.internal_proxy_key (
  id int primary key default 1 check (id = 1),
  value text not null
);
alter table public.internal_proxy_key enable row level security;
revoke all on public.internal_proxy_key from public, anon, authenticated;
-- Lue par track-audio-url avec la clé de service : droit donné explicitement (leçon du 24/11 : un « revoke … from public »
-- avait retiré à service_role le droit d'exécuter claim_media_prefix et cassé les envois).
grant select on public.internal_proxy_key to service_role;
insert into public.internal_proxy_key (id, value)
values (1, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (id) do nothing;

create or replace function public.request_client_ip()
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_headers json;
  v_key text;
  v_xff text;
  v_parts text[];
begin
  begin
    v_headers := current_setting('request.headers', true)::json;
  exception when others then
    return null;
  end;
  if v_headers is null then return null; end if;
  -- Adresse transmise par une fonction serveur LayerPitch (clé partagée, voir en-tête).
  v_key := v_headers->>'x-lp-proxy-key';
  if v_key is not null and v_key <> '' and v_key = (select value from public.internal_proxy_key where id = 1) then
    return nullif(left(btrim(coalesce(v_headers->>'x-lp-client-ip', '')), 64), '');
  end if;
  v_xff := v_headers->>'x-forwarded-for';
  if v_xff is null or v_xff = '' then return null; end if;
  v_parts := string_to_array(v_xff, ',');
  return nullif(left(btrim(v_parts[array_length(v_parts, 1)]), 64), '');
end;
$$;
-- Appelée seulement depuis les fonctions de vérification (droits du propriétaire de la base).
revoke all on function public.request_client_ip() from public, anon, authenticated;
