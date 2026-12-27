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
