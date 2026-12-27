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
