-- LayerPitch — Relecture client : retrait des anciens noms vidéo (15 décembre 2026).
--
-- La migration 20261123010000 (relecture commune vidéo + morceau) avait gardé reply_video_review_comment,
-- resolve_video_review_comment et delete_video_review_comment comme simples relais vers les fonctions communes
-- reply_review_comment / resolve_review_comment / delete_review_comment, le temps que capture-versioning.js
-- passe aux nouveaux noms. Main est en ligne depuis (plus aucune page ne les appelle) : on les retire.
drop function if exists public.reply_video_review_comment(uuid, text, text, boolean);
drop function if exists public.resolve_video_review_comment(uuid, boolean, boolean);
drop function if exists public.delete_video_review_comment(uuid, boolean);
