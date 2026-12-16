-- Import par assistant : un envoi dont un fichier a été jugé invalide par la porte (faux WAV, fausse image) passe en « failed ».
-- Il n'apparaît pas dans le Backstage, donc personne ne pouvait l'écarter, et le programme local ne pouvait plus l'annuler :
-- ses fichiers valides restaient sur le serveur jusqu'à la purge. L'annulation par le programme couvre maintenant aussi « failed ».
create or replace function public.assistant_cancel_import(p_composer uuid, p_import uuid)
returns jsonb
language sql
security definer
set search_path = public
as $$
  update public.pending_imports set status = 'discarded', added_at = now()
   where id = p_import and composer_id = p_composer and status in ('uploading', 'failed')
  returning files;
$$;
revoke all on function public.assistant_cancel_import(uuid, uuid) from public, anon, authenticated;
grant execute on function public.assistant_cancel_import(uuid, uuid) to service_role;
