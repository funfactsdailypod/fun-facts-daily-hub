-- Fun Facts Daily Hub — Anonymous Global Likes Table & Atomic Counter RPC
-- Paste into your existing Supabase project's SQL Editor and click Run once!

create table if not exists public.episode_likes (
  guid text primary key,
  total_likes integer not null default 0,
  fact_likes integer not null default 0,
  episode_likes integer not null default 0,
  tip_likes integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.episode_likes enable row level security;

drop policy if exists "Public can read episode likes" on public.episode_likes;
create policy "Public can read episode likes"
  on public.episode_likes for select
  using (true);

create or replace function public.ffd_increment_like(
  p_guid text,
  p_kind text default 'episode',
  p_delta integer default 1
)
returns void
language plpgsql
security definer
as $$
declare
  v_delta integer := case when p_delta >= 0 then 1 else -1 end;
begin
  insert into public.episode_likes (guid, total_likes, fact_likes, episode_likes, tip_likes, updated_at)
  values (
    p_guid,
    greatest(0, v_delta),
    case when p_kind = 'fact' then greatest(0, v_delta) else 0 end,
    case when p_kind not in ('fact', 'tip') then greatest(0, v_delta) else 0 end,
    case when p_kind = 'tip' then greatest(0, v_delta) else 0 end,
    now()
  )
  on conflict (guid) do update set
    total_likes = greatest(0, public.episode_likes.total_likes + v_delta),
    fact_likes = case when p_kind = 'fact' then greatest(0, public.episode_likes.fact_likes + v_delta) else public.episode_likes.fact_likes end,
    episode_likes = case when p_kind not in ('fact', 'tip') then greatest(0, public.episode_likes.episode_likes + v_delta) else public.episode_likes.episode_likes end,
    tip_likes = case when p_kind = 'tip' then greatest(0, public.episode_likes.tip_likes + v_delta) else public.episode_likes.tip_likes end,
    updated_at = now();
end;
$$;

grant execute on function public.ffd_increment_like(text, text, integer) to anon, authenticated;
