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
begin;

-- An incident report is itself a customer-service ticket. Ticket details are private.
create table if not exists public.visit_incident_tickets (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.visit_requests(id),
  reporter_id uuid not null references auth.users(id),
  reporter_role text not null check (reporter_role in ('patient','visitor')),
  category text not null check (category in ('mismatch','inappropriate_behavior')),
  description text not null check (char_length(btrim(description)) between 5 and 1000),
  status text not null default 'open' check (status in ('open','resolved')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id),
  resolution text check (resolution is null or char_length(btrim(resolution)) between 5 and 500),
  check ((status='open' and resolved_at is null and resolved_by is null and resolution is null)
      or (status='resolved' and resolved_at is not null and resolved_by is not null and resolution is not null))
);
create unique index if not exists one_open_incident_per_reporter_visit
  on public.visit_incident_tickets(visit_id,reporter_id) where status='open';
create index if not exists incident_tickets_visit_status on public.visit_incident_tickets(visit_id,status);
create index if not exists incident_tickets_owner on public.visit_incident_tickets(reporter_id,created_at desc);

-- Release control only: no payment amount, charge, transfer or payment provider is
-- represented here. A real escrow integration must consult this gate atomically.
create table if not exists public.visit_escrow_holds (
  visit_id uuid primary key references public.visit_requests(id),
  blocked boolean not null,
  held_at timestamptz not null default now(),
  unblocked_at timestamptz,
  check ((blocked and unblocked_at is null) or (not blocked and unblocked_at is not null))
);

alter table public.visit_incident_tickets enable row level security;
alter table public.visit_escrow_holds enable row level security;
revoke all on public.visit_incident_tickets,public.visit_escrow_holds from public,anon,authenticated,service_role;

-- Server-only helper. The public API derives actor and role from the session.
create or replace function public.incident_reportable_visits(actor uuid, actor_role text)
returns table(id uuid, visitor_name text, visit_date text, start_time text, status text, has_open_report boolean)
language sql stable security definer set search_path = '' as $$
  select r.id,v.name,r.visit_date::text,r.start_time::text,r.status,
    exists(select from public.visit_incident_tickets t
           where t.visit_id=r.id and t.reporter_id=actor and t.status='open')
  from public.visit_requests r join public.visitors v on v.id=r.visitor_id
  where actor is not null and r.status in ('confirmed','completed')
    and ((actor_role='patient' and r.patient_id=actor)
      or (actor_role='visitor' and r.approved_account_id=actor and v.account_id=actor))
  order by r.visit_date desc,r.start_time desc,r.id;
$$;

create or replace function public.incident_tickets(actor uuid, actor_role text)
returns table(id uuid,visit_id uuid,visitor_name text,reporter_role text,category text,
    description text,status text,created_at timestamptz,resolved_at timestamptz,
    resolution text,release_blocked boolean)
language sql stable security definer set search_path = '' as $$
  select t.id,t.visit_id,v.name,t.reporter_role,t.category,t.description,t.status,
    t.created_at,t.resolved_at,t.resolution,coalesce(h.blocked,false)
  from public.visit_incident_tickets t
  join public.visit_requests r on r.id=t.visit_id
  join public.visitors v on v.id=r.visitor_id
  left join public.visit_escrow_holds h on h.visit_id=t.visit_id
  where actor is not null and
    (actor_role='admin' or (actor_role in ('patient','visitor') and t.reporter_id=actor and t.reporter_role=actor_role))
  order by (t.status='open') desc,t.created_at desc,t.id;
$$;

-- The booking is the serialization point for creating and resolving incidents.
-- Report, support ticket and release hold all commit or roll back together.
create or replace function public.submit_visit_incident(visit uuid, actor uuid, actor_role text,
    incident_category text, incident_description text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  booking public.visit_requests%rowtype;
  ticket_id uuid;
begin
  select * into booking from public.visit_requests r where r.id=visit for update;
  if not found or actor is null or booking.status not in ('confirmed','completed') or
    not coalesce((actor_role='patient' and booking.patient_id=actor)
      or (actor_role='visitor' and booking.approved_account_id=actor and
        exists(select from public.visitors v where v.id=booking.visitor_id and v.account_id=actor)),false)
    then return jsonb_build_object('status','unavailable'); end if;
  if incident_category is null or incident_category not in ('mismatch','inappropriate_behavior')
    or incident_description is null or char_length(btrim(incident_description)) not between 5 and 1000
    then raise exception 'Invalid incident'; end if;
  insert into public.visit_incident_tickets(visit_id,reporter_id,reporter_role,category,description)
    values(visit,actor,actor_role,incident_category,btrim(incident_description))
    on conflict (visit_id,reporter_id) where status='open' do nothing
    returning id into ticket_id;
  if not found then return jsonb_build_object('status','duplicate'); end if;
  insert into public.visit_escrow_holds as h(visit_id,blocked,held_at,unblocked_at)
    values(visit,true,now(),null)
    on conflict (visit_id) do update set blocked=true,
      held_at=case when h.blocked then h.held_at else now() end,
      unblocked_at=null;
  return jsonb_build_object('status','created','ticket_id',ticket_id,'release_blocked',true);
end;
$$;

-- Only the backend's authorized support/admin route may call this function.
-- Closing one ticket cannot unblock a booking with another open ticket.
create or replace function public.resolve_visit_incident(ticket uuid, staff uuid, decision text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  booking_id uuid;
  still_blocked boolean;
begin
  if staff is null or decision is null or char_length(btrim(decision)) not between 5 and 500
    then raise exception 'Invalid resolution'; end if;
  select t.visit_id into booking_id from public.visit_incident_tickets t where t.id=ticket;
  if not found then return jsonb_build_object('status','unavailable'); end if;
  perform 1 from public.visit_requests r where r.id=booking_id for update;
  update public.visit_incident_tickets t
    set status='resolved',resolved_at=now(),resolved_by=staff,resolution=btrim(decision)
    where t.id=ticket and t.status='open';
  if not found then return jsonb_build_object('status','already_resolved'); end if;
  select exists(select from public.visit_incident_tickets t where t.visit_id=booking_id and t.status='open')
    into still_blocked;
  update public.visit_escrow_holds h set blocked=still_blocked,
    unblocked_at=case when still_blocked then null else now() end
    where h.visit_id=booking_id;
  return jsonb_build_object('status','resolved','ticket_id',ticket,'release_blocked',still_blocked);
end;
$$;

-- Fail closed for unknown/non-completed visits. This is a prerequisite check,
-- NOT permission to debit, credit or transfer actual money.
create or replace function public.can_release_visit_escrow(visit uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select from public.visit_requests r where r.id=visit and r.status='completed'
    and r.visit_date+r.start_time+r.duration_hours*interval '1 hour' <= timezone('Asia/Jerusalem',now())
    and not exists(select from public.visit_escrow_holds h where h.visit_id=r.id and h.blocked)
    and not exists(select from public.visit_incident_tickets t where t.visit_id=r.id and t.status='open'));
$$;

revoke all on function public.incident_reportable_visits(uuid,text),public.incident_tickets(uuid,text),
  public.submit_visit_incident(uuid,uuid,text,text,text),public.resolve_visit_incident(uuid,uuid,text),
  public.can_release_visit_escrow(uuid) from public,anon,authenticated;
grant execute on function public.incident_reportable_visits(uuid,text),public.incident_tickets(uuid,text),
  public.submit_visit_incident(uuid,uuid,text,text,text),public.resolve_visit_incident(uuid,uuid,text),
  public.can_release_visit_escrow(uuid) to service_role;
commit;
