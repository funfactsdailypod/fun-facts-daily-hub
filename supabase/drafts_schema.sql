-- ============================================================================
-- Fun Facts Daily Hub — Human-in-the-Loop Daily Drafts & Admin Review Schema
-- Paste into your existing Supabase project's SQL Editor and click Run once!
--
-- IMPORTANT: Change 'FunFactsReview2026!' on line 28 to your own strong
-- password before clicking Run!
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Private Admin Password Table (ZERO public read/write policies)
create table if not exists public.ffd_admin_secrets (
  key text primary key,
  password_hash text not null,
  updated_at timestamptz not null default now()
);

alter table public.ffd_admin_secrets enable row level security;

-- Revoke all direct table access from anon/authenticated; only SECURITY DEFINER RPCs verify passwords
revoke all on public.ffd_admin_secrets from anon, authenticated;

-- Set/update your Review Dashboard password here:
insert into public.ffd_admin_secrets (key, password_hash, updated_at)
values (
  'review_admin',
  crypt('THI5isTH3P455a2hlandcat2', gen_salt('bf')),
  now()
)
on conflict (key) do update set
  password_hash = excluded.password_hash,
  updated_at = now();

-- 2. Episode Drafts Table (Pending -> Reviewed/Edited by Kyle -> Approved & Live)
create table if not exists public.episode_drafts (
  guid text primary key,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  title text not null,
  pub_date text,
  duration_sec integer not null default 840,
  artwork_url text,
  audio_url text,
  apple_url text,
  raw_description text,
  draft_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  approved_at timestamptz
);

alter table public.episode_drafts enable row level security;

-- Public hub visitors can ONLY read approved episodes (never pending or rejected!)
drop policy if exists "Public can read approved episode drafts" on public.episode_drafts;
create policy "Public can read approved episode drafts"
  on public.episode_drafts for select
  using (status = 'approved');

-- Helper to verify admin password
create or replace function public.ffd_verify_admin(p_password text)
returns boolean
language plpgsql
security definer
as $$
declare
  v_hash text;
begin
  select password_hash into v_hash
  from public.ffd_admin_secrets
  where key = 'review_admin';
  if v_hash is null then
    return false;
  end if;
  return crypt(coalesce(p_password, ''), v_hash) = v_hash;
end;
$$;

-- Admin RPC: List ALL drafts (pending, approved, rejected)
create or replace function public.ffd_admin_list_drafts(p_password text)
returns setof public.episode_drafts
language plpgsql
security definer
as $$
begin
  if not public.ffd_verify_admin(p_password) then
    raise exception 'Invalid admin password';
  end if;
  return query
    select * from public.episode_drafts
    order by created_at desc;
end;
$$;

-- Admin RPC: Save or update a draft (used by both the Weekday Draft Agent and /review.html edits)
create or replace function public.ffd_admin_upsert_draft(
  p_password text,
  p_guid text,
  p_status text,
  p_title text,
  p_pub_date text,
  p_duration_sec integer,
  p_artwork_url text,
  p_audio_url text,
  p_apple_url text,
  p_raw_description text,
  p_draft_payload jsonb
)
returns public.episode_drafts
language plpgsql
security definer
as $$
declare
  v_row public.episode_drafts;
  v_status text := case when p_status in ('pending', 'approved', 'rejected') then p_status else 'pending' end;
begin
  if not public.ffd_verify_admin(p_password) then
    raise exception 'Invalid admin password';
  end if;

  insert into public.episode_drafts (
    guid, status, title, pub_date, duration_sec, artwork_url, audio_url, apple_url,
    raw_description, draft_payload, updated_at, approved_at
  )
  values (
    p_guid, v_status, p_title, p_pub_date, coalesce(p_duration_sec, 840),
    p_artwork_url, p_audio_url, p_apple_url, p_raw_description,
    coalesce(p_draft_payload, '{}'::jsonb), now(),
    case when v_status = 'approved' then now() else null end
  )
  on conflict (guid) do update set
    status = v_status,
    title = excluded.title,
    pub_date = coalesce(excluded.pub_date, public.episode_drafts.pub_date),
    duration_sec = coalesce(excluded.duration_sec, public.episode_drafts.duration_sec),
    artwork_url = coalesce(excluded.artwork_url, public.episode_drafts.artwork_url),
    audio_url = coalesce(excluded.audio_url, public.episode_drafts.audio_url),
    apple_url = coalesce(excluded.apple_url, public.episode_drafts.apple_url),
    raw_description = coalesce(excluded.raw_description, public.episode_drafts.raw_description),
    draft_payload = excluded.draft_payload,
    updated_at = now(),
    approved_at = case when v_status = 'approved' then coalesce(public.episode_drafts.approved_at, now()) else null end
  returning * into v_row;

  return v_row;
end;
$$;

-- Admin RPC: Delete a draft permanently
create or replace function public.ffd_admin_delete_draft(p_password text, p_guid text)
returns boolean
language plpgsql
security definer
as $$
begin
  if not public.ffd_verify_admin(p_password) then
    raise exception 'Invalid admin password';
  end if;
  delete from public.episode_drafts where guid = p_guid;
  return true;
end;
$$;

grant execute on function public.ffd_verify_admin(text) to anon, authenticated;
grant execute on function public.ffd_admin_list_drafts(text) to anon, authenticated;
grant execute on function public.ffd_admin_upsert_draft(text, text, text, text, text, integer, text, text, text, text, jsonb) to anon, authenticated;
grant execute on function public.ffd_admin_delete_draft(text, text) to anon, authenticated;
