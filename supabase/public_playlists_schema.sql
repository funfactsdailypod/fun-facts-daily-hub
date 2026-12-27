-- ============================================================================
-- Fun Facts Daily Hub — Public Community Playlists Schema
-- Paste into your existing Supabase project's SQL Editor and click Run once!
-- ============================================================================

create table if not exists public.public_playlists (
  id text primary key,
  title text not null check (char_length(title) between 1 and 80),
  tagline text not null default '' check (char_length(tagline) <= 180),
  icon text not null default '🎧',
  color text not null default '#FF7A00',
  creator_name text not null default 'Curious Listener' check (char_length(creator_name) <= 32),
  episode_guids jsonb not null default '[]'::jsonb,
  likes_count integer not null default 0,
  remixed_from text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.public_playlists enable row level security;

drop policy if exists "Public can read community playlists" on public.public_playlists;
create policy "Public can read community playlists"
  on public.public_playlists for select
  using (true);

drop policy if exists "Public can publish community playlists" on public.public_playlists;
create policy "Public can publish community playlists"
  on public.public_playlists for insert
  with check (jsonb_typeof(episode_guids) = 'array' and jsonb_array_length(episode_guids) between 1 and 100);

create or replace function public.ffd_like_public_playlist(
  p_id text,
  p_delta integer default 1
)
returns integer
language plpgsql
security definer
as $$
declare
  v_delta integer := case when p_delta >= 0 then 1 else -1 end;
  v_new integer;
begin
  update public.public_playlists
  set likes_count = greatest(0, likes_count + v_delta),
      updated_at = now()
  where id = p_id
  returning likes_count into v_new;

  return coalesce(v_new, 0);
end;
$$;

grant execute on function public.ffd_like_public_playlist(text, integer) to anon, authenticated;
