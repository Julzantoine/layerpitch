-- Nettoyage de la sonde temporaire du 9/12 (20261209060000_debug_request_ip_temp.sql) : la fonction n'existe plus.
drop function if exists public.debug_request_ip();
