-- LayerPitch — épingler des entrées de la barre latérale (07/12).
--
-- 1. Feu vert « nav_pins » : zone « Épinglés » de la nouvelle barre du Backstage. Admin seulement jusqu'au feu vert :
--      select public.set_feature_released('nav_pins', true);
-- 2. set_my_home_prefs accepte une clé de plus : menu_pinned (5 entrées au plus). Reprend la fonction ENTIÈRE de la migration
--    20261116010000 : la dernière appliquée gagne, donc celle-ci ne retire rien.

insert into public.feature_flags (key, description) values
  ('nav_pins', 'Barre latérale du Backstage : épingler jusqu''à 5 entrées sous Accueil (07/12) ; admin seulement jusqu''au feu vert.')
on conflict (key) do nothing;

create or replace function public.set_my_home_prefs(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  clean jsonb := '{}'::jsonb;
  k text;
  v jsonb;
  result jsonb;
begin
  if auth.uid() is null then raise exception 'Non autorisé'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Réglages invalides'; end if;
  if length(p::text) > 2000 then raise exception 'Réglages trop longs'; end if;
  for k, v in select * from jsonb_each(p) loop
    if k in ('tour_done', 'tour_dismissed', 'help_off', 'ui_advanced', 'studio_tour_dismissed') then
      if jsonb_typeof(v) <> 'boolean' then raise exception '% doit être vrai ou faux', k; end if;
      clean := clean || jsonb_build_object(k, v);
    elsif k = 'menu_hidden' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 30 then raise exception 'menu_hidden : 30 éléments au plus'; end if;
      clean := clean || jsonb_build_object(k, v);
    elsif k = 'menu_pinned' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 5 then raise exception 'menu_pinned : 5 éléments au plus'; end if;
      clean := clean || jsonb_build_object(k, v);
    elsif k = 'section_tours_seen' then
      -- Clé de la migration 20261114010000_section_tours (branche des visites de section) : reprise telle quelle ici, car chaque migration
      -- redéfinit la fonction ENTIÈRE ; la dernière appliquée gagne, et celle-ci est datée après l'autre, donc elle garde les deux clés.
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 20 then raise exception 'section_tours_seen : 20 éléments au plus'; end if;
      clean := clean || jsonb_build_object(k, (
        select coalesce(jsonb_agg(distinct e), '[]'::jsonb) from (
          select jsonb_array_elements_text(coalesce((select home_prefs -> 'section_tours_seen' from public.profiles where id = auth.uid()), '[]'::jsonb)) as e
          union
          select jsonb_array_elements_text(v)
        ) u));
    elsif k in ('home_cards_hidden', 'studio_cards_hidden') then
      -- « Personnaliser la page d'accueil » (16/11) : identifiants des cartes que la personne masque.
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 20 then raise exception '% : 20 éléments au plus', k; end if;
      clean := clean || jsonb_build_object(k, v);
    elsif k = 'recent' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 3 then raise exception 'recent : 3 éléments au plus'; end if;
      clean := clean || jsonb_build_object(k, v);
    end if;
    -- toute autre clé est ignorée
  end loop;
  update public.profiles set home_prefs = coalesce(home_prefs, '{}'::jsonb) || clean where id = auth.uid()
    returning home_prefs into result;
  return coalesce(result, '{}'::jsonb);
end;
$$;
revoke execute on function public.set_my_home_prefs(jsonb) from public, anon;
grant execute on function public.set_my_home_prefs(jsonb) to authenticated;

