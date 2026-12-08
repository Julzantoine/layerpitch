-- LayerPitch — Charte jour / nuit de la landing appliquée aux espaces connectés (8 décembre).
-- Admin seulement jusqu'au feu vert :
--   select public.set_feature_released('charte_jour_nuit', true);
insert into public.feature_flags (key, description) values
  ('charte_jour_nuit', 'Charte jour / nuit (08/12) : Backstage et espaces aux couleurs de la landing (jour bleu, nuit graphite et vert) ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;
