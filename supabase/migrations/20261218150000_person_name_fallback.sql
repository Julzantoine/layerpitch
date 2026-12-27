-- Relecture du 18/12 (lot R3, point 10) : tant qu'une personne n'a pas donné son nom, tout le monde s'appelait « Un membre » et on ne
-- distinguait plus les gens (tchat, tâches, notes, liste d'assignation). person_name() renvoie maintenant un nom provisoire
-- « Membre · 4821 », stable pour une même personne (4 chiffres tirés de son identifiant), jamais son adresse e-mail.
-- Une personne sans profil reste NULL, comme avant. Le nom réel (display_name) et get_my_identity() ne changent pas : la fenêtre
-- « Comment tu t'appelles ? » continue de savoir qui n'a pas encore donné son nom. Rejouable (create or replace).
create or replace function public.person_name(p_profile uuid) returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(display_name, 'Membre · ' || lpad((abs(hashtext(id::text)::bigint) % 10000)::text, 4, '0'))
  from public.profiles where id = p_profile
$$;
