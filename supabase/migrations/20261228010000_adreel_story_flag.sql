-- Histoire guidée (28/12) : bloc d'AdReel « Histoire guidée » (ad_reels.blocks, sans changement de schéma). Feu vert
-- « adreel_story », admin seulement jusqu'au feu vert : il ne réserve que l'AJOUT du bloc dans le Backstage, une histoire déjà
-- posée s'affiche sur la page publique.
insert into public.feature_flags (key, description) values
  ('adreel_story', 'Histoire guidée dans un AdReel (28/12) — une phrase, un bouton, la musique réagit ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;
