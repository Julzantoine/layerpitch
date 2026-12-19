-- Notes des feux verts (19/12) : le contenu de layerpitch-docs/feux-verts-admin.md (où essayer, quoi vérifier, état des
-- migrations) vit désormais en base et s'affiche dans le panneau admin, section « Feux verts ».
-- Table RÉSERVÉE à l'admin (contrairement à feature_flags, lisible par tous) : ces notes sont internes. Le contenu
-- n'est PAS dans cette migration : il est importé par scripts/import-feature-notes.js (le doc reste privé).
create table if not exists public.feature_notes (
  id bigint generated always as identity primary key,
  slug text not null unique,
  title text not null,
  flag_keys text[] not null default '{}',
  body text not null default '',
  sort integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.feature_notes enable row level security;
create policy "admin read" on public.feature_notes for select using (public.is_admin());
create policy "admin insert" on public.feature_notes for insert with check (public.is_admin());
create policy "admin update" on public.feature_notes for update using (public.is_admin()) with check (public.is_admin());
create policy "admin delete" on public.feature_notes for delete using (public.is_admin());
grant select, insert, update, delete on public.feature_notes to authenticated;
