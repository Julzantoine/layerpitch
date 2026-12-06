-- LayerPitch — feu vert « ouvrir une section de la barre dans un nouvel onglet » (06/12).
--
-- Backstage : clic droit sur une ligne de la barre latérale (Musiques, Sfx, Packs, AdReels…) -> « Ouvrir dans un nouvel onglet » ;
-- Cmd/Ctrl + clic et clic molette ouvrent directement la section dans un nouvel onglet. Aucune table ni colonne.
-- Admin seulement jusqu'au feu vert :
--   select public.set_feature_released('nav_new_tab', true);
insert into public.feature_flags (key, description) values
  ('nav_new_tab', 'Barre latérale du Backstage : clic droit « Ouvrir dans un nouvel onglet », Cmd/Ctrl + clic et clic molette (06/12) ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;
