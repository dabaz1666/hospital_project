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
begin;
create extension if not exists btree_gist;
create extension if not exists pg_trgm;
set local search_path = public, extensions, pg_catalog;
create index if not exists visitors_hospital_search on public.visitors using gin (hospital gin_trgm_ops);
alter table public.visitors add column if not exists account_id uuid unique references auth.users(id) on delete set null;
alter table public.visit_requests
  add column if not exists patient_id uuid references auth.users(id) on delete set null,
  add column if not exists approved_account_id uuid references auth.users(id) on delete set null;

-- Existing bookings remain unassigned. Never infer identity from names or phone numbers.
alter table public.visit_requests enable row level security;
revoke all on public.visit_requests, public.visitors from public, anon, authenticated;
create index if not exists visits_by_patient on public.visit_requests(patient_id, created_at desc);
create index if not exists visits_by_account on public.visit_requests(approved_account_id, status);
create index if not exists visitor_rating on public.visitors(rating desc);

-- Hospital-local, half-open intervals. An overlap aborts the entire write.
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.visit_requests'::regclass
                 and conname='no_overlapping_visits') then
    alter table public.visit_requests add constraint no_overlapping_visits
      exclude using gist (visitor_id with =,
        tsrange(visit_date + start_time, visit_date + start_time + duration_hours * interval '1 hour', '[)') with &&)
      where (status in ('pending','confirmed'));
  end if;
end $$;

-- A family account may be reused for another patient. Keep the identifier private.
alter table public.account_profiles add column if not exists episode_id uuid not null default gen_random_uuid();
alter table public.visit_requests add column if not exists episode_id uuid;
create or replace function public.rotate_episode() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.kind='patient' and (old.details->>'patientName' is distinct from new.details->>'patientName'
      or old.details->>'hospital' is distinct from new.details->>'hospital') then
    new.episode_id := gen_random_uuid();
  else
    new.episode_id := old.episode_id;
  end if;
  return new;
end;
$$;
create or replace trigger rotate_episode before update on public.account_profiles
for each row execute function public.rotate_episode();

create or replace function public.bind_episode() returns trigger
language plpgsql set search_path = '' as $$
begin
  select p.episode_id into new.episode_id from public.account_profiles p
  where p.owner_id=new.patient_id and p.kind='patient' and p.details->>'hospital'=new.hospital;
  return new;
end;
$$;
create or replace trigger bind_episode before insert on public.visit_requests
for each row execute function public.bind_episode();

-- Snapshot the verified directory link at approval, never from client input.
create or replace function public.confirm_visit(visit uuid)
returns setof uuid language sql security invoker set search_path = '' as $$
  update public.visit_requests r set status='confirmed', approved_account_id=v.account_id
  from public.visitors v
  where r.id=visit and r.status='pending' and r.patient_id is not null
    and r.visitor_id=v.id and v.verified and v.account_id is not null
    and r.patient_id<>v.account_id
    and exists(select from public.account_profiles p where p.owner_id=r.patient_id
               and p.kind='patient' and p.episode_id=r.episode_id)
    and r.visit_date+r.start_time+r.duration_hours*interval '1 hour' > timezone('Asia/Jerusalem',now())
  returning r.id;
$$;

-- Resolve authorization and data in the same snapshot. Never return notes or phone.
create or replace function public.visit_patient(visit uuid, viewer uuid)
returns setof jsonb language sql stable security invoker set search_path = '' as $$
  select p.details from public.visit_requests r
  join public.account_profiles p on p.owner_id=r.patient_id and p.kind='patient' and p.episode_id=r.episode_id
  join public.visitors v on v.id=r.visitor_id
  where r.id=visit and r.status='confirmed' and v.verified and p.details->>'hospital'=r.hospital
    and v.account_id=viewer and r.approved_account_id=viewer
    and r.visit_date+r.start_time+r.duration_hours*interval '1 hour' > timezone('Asia/Jerusalem',now());
$$;
revoke all on function public.visit_patient(uuid,uuid), public.confirm_visit(uuid) from public, anon, authenticated;
grant execute on function public.visit_patient(uuid,uuid), public.confirm_visit(uuid) to service_role;
commit;
begin;

create table if not exists public.visit_reviews (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null unique references public.visit_requests(id),
  visitor_id uuid not null references public.visitors(id),
  rating integer not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 1000),
  created_at timestamptz not null default now()
);
alter table public.visit_reviews enable row level security;
revoke all on public.visit_reviews from public, anon, authenticated, service_role;
create index if not exists reviews_by_visitor on public.visit_reviews(visitor_id, created_at desc);

-- Only an admin using the backend can explicitly mark a confirmed, elapsed visit complete.
create or replace function public.complete_visit(visit uuid)
returns setof uuid language sql security definer set search_path = '' as $$
  update public.visit_requests r set status='completed'
  where r.id=visit and r.status='confirmed'
    and r.visit_date+r.start_time+r.duration_hours*interval '1 hour' <= timezone('Asia/Jerusalem',now())
  returning r.id;
$$;

create or replace function public.reviewable_visits(reviewer uuid)
returns table(id uuid, visitor_id uuid, visitor_name text, visit_date text, start_time text, reviewed boolean)
language sql stable security definer set search_path = '' as $$
  select r.id,r.visitor_id,v.name,r.visit_date::text,r.start_time::text,
         exists(select from public.visit_reviews x where x.visit_id=r.id)
  from public.visit_requests r join public.visitors v on v.id=r.visitor_id
  where r.patient_id=reviewer and r.status='completed'
    and r.visit_date+r.start_time+r.duration_hours*interval '1 hour' <= timezone('Asia/Jerusalem',now())
  order by r.visit_date desc,r.start_time desc,r.id;
$$;

-- Lock the booking and visitor before insertion. The unique constraint is a second
-- line of defence, and concurrent reviews for one visitor serialize the average update.
create or replace function public.submit_visit_review(visit uuid, reviewer uuid, stars integer, review_text text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  booking public.visit_requests%rowtype;
  created public.visit_reviews%rowtype;
begin
  select * into booking from public.visit_requests r where r.id=visit for update;
  if not found or booking.patient_id is distinct from reviewer or booking.status <> 'completed'
      or booking.visit_date+booking.start_time+booking.duration_hours*interval '1 hour' > timezone('Asia/Jerusalem',now())
      or reviewer is null then
    return jsonb_build_object('status','unavailable');
  end if;
  if stars is null or stars not between 1 and 5 or review_text is null or char_length(review_text)>1000 then
    raise exception 'Invalid review';
  end if;
  perform 1 from public.visitors v where v.id=booking.visitor_id for update;
  insert into public.visit_reviews(visit_id,visitor_id,rating,comment)
  values (booking.id,booking.visitor_id,stars,btrim(review_text))
  on conflict (visit_id) do nothing returning * into created;
  if not found then return jsonb_build_object('status','duplicate'); end if;
  update public.visitors v set rating=(
    select round(avg(x.rating),1) from public.visit_reviews x where x.visitor_id=v.id
  ) where v.id=booking.visitor_id;
  return jsonb_build_object('status','created','review',
    jsonb_build_object('id',created.id,'rating',created.rating,'comment',created.comment,'created_at',created.created_at));
end;
$$;

-- No reviewer, patient, visit or medical identifiers in the public review profile.
create or replace function public.visitor_review_profile(visitor uuid, owner uuid, sort_order text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'visitor_id',v.id,'name',v.name,'average_rating',round(avg(x.rating),2),
    'review_count',count(x.id),'reviews',
    coalesce(jsonb_agg(jsonb_build_object('id',x.id,'rating',x.rating,'comment',x.comment,'created_at',x.created_at)
      order by
        case when sort_order='rating_high' then x.rating end desc,
        case when sort_order='rating_low' then x.rating end asc,
        case when sort_order='oldest' then x.created_at end asc,
        x.created_at desc,x.id) filter(where x.id is not null),'[]'::jsonb))
  from public.visitors v left join public.visit_reviews x on x.visitor_id=v.id
  where (visitor is not null and owner is null and v.id=visitor and v.verified)
     or (visitor is null and owner is not null and v.account_id=owner)
  group by v.id,v.name;
$$;

revoke all on function public.complete_visit(uuid),
  public.reviewable_visits(uuid), public.submit_visit_review(uuid,uuid,integer,text),
  public.visitor_review_profile(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.complete_visit(uuid),
  public.reviewable_visits(uuid), public.submit_visit_review(uuid,uuid,integer,text),
  public.visitor_review_profile(uuid,uuid,text) to service_role;
commit;
