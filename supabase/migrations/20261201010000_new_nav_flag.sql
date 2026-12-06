-- LayerPitch — feu vert de la nouvelle barre latérale « Ressources / Créations » (01/12, étape 1).
--
-- Aucune table ni colonne. Le choix « ancienne / nouvelle barre » et les sections repliées restent dans le navigateur.
-- Admin seulement jusqu'au feu vert :
--   select public.set_feature_released('new_nav', true);
insert into public.feature_flags (key, description) values
  ('new_nav', 'Nouvelle barre latérale du Backstage (01/12) — sections Ressources, Créations, Commun, Audience et revenus ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;
