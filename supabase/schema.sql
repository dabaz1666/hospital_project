create extension if not exists pgcrypto;

create table if not exists public.visitors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  hospital text not null,
  languages text[] not null default '{}',
  interests text[] not null default '{}',
  hourly_rate integer not null check (hourly_rate > 0),
  rating numeric(2, 1) not null default 5.0 check (rating between 0 and 5),
  verified boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.visit_requests (
  id uuid primary key default gen_random_uuid(),
  visitor_id uuid not null references public.visitors(id),
  requester_name text not null,
  phone text not null,
  hospital text not null,
  visit_date date not null,
  start_time time not null,
  duration_hours integer not null default 1 check (duration_hours between 1 and 8),
  notes text not null default '',
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'declined', 'cancelled', 'completed')),
  created_at timestamptz not null default now()
);

alter table public.visitors enable row level security;
alter table public.visit_requests enable row level security;

-- The backend uses the server-only service role through Supabase's Data API.
-- Client roles receive no automatic access to these tables.
grant select on table public.visitors to service_role;
grant select, insert, update, delete on table public.visit_requests to service_role;

insert into public.visitors (id, name, hospital, languages, interests, hourly_rate, rating, verified)
values
  ('11111111-1111-4111-8111-111111111111', 'יוני כהן', 'שיבא תל השומר', array['עברית', 'אנגלית'], array['שיחה', 'מוזיקה'], 65, 4.9, true),
  ('22222222-2222-4222-8222-222222222222', 'נועה לוי', 'איכילוב', array['עברית', 'רוסית'], array['קריאה', 'שחמט'], 70, 4.8, true),
  ('33333333-3333-4333-8333-333333333333', 'אדם מזרחי', 'הדסה עין כרם', array['עברית', 'ערבית'], array['שיחה', 'ספורט'], 60, 4.7, true)
on conflict (id) do nothing;

begin;
create table if not exists public.account_profiles (
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('visitor','patient')),
  details jsonb not null check (jsonb_typeof(details) = 'object'),
  review_required boolean not null default false,
  primary key (owner_id, kind)
);
alter table public.account_profiles enable row level security;
revoke all on public.account_profiles from public, anon, authenticated, service_role;
grant select, insert, update on public.account_profiles to service_role;
create or replace function public.review_profile_identity() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.kind = 'visitor' and
    (old.details->'age' is distinct from new.details->'age'
     or old.details->'gender' is distinct from new.details->'gender') then
    new.review_required := true;
  end if;
  return new;
end;
$$;
create or replace trigger check_profile_identity before update on public.account_profiles
for each row execute function public.review_profile_identity();
commit;
