-- Uruchom raz w Supabase: SQL Editor → New query → wklej → Run.
-- Tabela na pokoje. RLS bez żadnych reguł blokuje publiczny dostęp;
-- serwer używa klucza secret (service_role), który RLS omija.
create table if not exists public.retro_rooms (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.retro_rooms enable row level security;
-- potrzebne, gdy przy tworzeniu projektu odznaczono "Grant API access to new tables automatically"
grant select, insert, update, delete on public.retro_rooms to service_role;

-- Prywatny bucket na obrazki (max 1 MB na plik).
insert into storage.buckets (id, name, public, file_size_limit)
values ('retro-images', 'retro-images', false, 1048576)
on conflict (id) do nothing;
