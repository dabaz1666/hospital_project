#!/bin/sh
# Run from the repository root against a disposable PostgreSQL container only.
set -eu
db=$(docker run --rm -d --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine)
trap 'docker stop "$db" >/dev/null' EXIT
sql() { docker exec -i "$db" psql -XqAt -U postgres -v ON_ERROR_STOP=1 "$@"; }
until docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; do sleep 1; done
sql <<'SQL'
create schema auth;
create table auth.users(id uuid primary key);
create role service_role bypassrls;
create role anon;
create role authenticated;
SQL
sql < supabase/schema.sql
sql <<'SQL'
insert into auth.users values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
update public.visitors set account_id='00000000-0000-0000-0000-000000000002' where id='11111111-1111-4111-8111-111111111111';
insert into public.account_profiles(owner_id,kind,details)
values ('00000000-0000-0000-0000-000000000001','patient','{"patientName":"First","hospital":"Test","room":"203"}');
SQL
insert="insert into public.visit_requests(patient_id,visitor_id,requester_name,phone,hospital,visit_date,start_time,duration_hours)
values ('00000000-0000-0000-0000-000000000001','11111111-1111-4111-8111-111111111111','Test','000000000','Test'"
# Wait until the first transaction has inserted but not committed.
sql -c "begin; $insert,'2099-01-01','23:00',2); select pg_sleep(2); commit;" &
first=$!
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ] && break
  sleep 0.1
done
[ "$attempt" != 10 ] || exit 1
if conflict=$(sql -c "$insert,'2099-01-02','00:30',1)" 2>&1); then exit 1; fi
echo "$conflict" | grep -q no_overlapping_visits
wait "$first"
sql -c "$insert,'2099-01-02','01:00',1)"
sql <<'SQL'
set role service_role;
do $$
declare
  viewer uuid := '00000000-0000-0000-0000-000000000002';
  visit uuid := (select id from public.visit_requests where start_time='23:00');
begin
  if has_function_privilege('authenticated','public.visit_patient(uuid,uuid)','EXECUTE')
    or has_table_privilege('anon','public.visit_requests','SELECT') then raise exception 'public access'; end if;
  if exists(select from public.visit_patient(visit,viewer)) then raise exception 'pending'; end if;
  if not exists(select from public.confirm_visit(visit)) then raise exception 'approval failed'; end if;
  if exists(select from public.visit_patient(visit,gen_random_uuid())) then raise exception 'wrong viewer'; end if;
  if (select v->>'room' from public.visit_patient(visit,viewer) v) is distinct from '203' then raise exception 'missing room'; end if;
  update public.account_profiles set details=details || '{"room":"305"}';
  if (select v->>'room' from public.visit_patient(visit,viewer) v) is distinct from '305' then raise exception 'room change'; end if;
  update public.visit_requests set status='cancelled'  where id=visit;
  if exists(select from public.visit_patient(visit,viewer)) then raise exception 'cancelled'; end if;
  select id into visit from public.visit_requests where start_time='01:00';
  if not exists(select from public.confirm_visit(visit)) then raise exception 'second approval'; end if;
  update public.account_profiles set details=details || '{"patientName":"Second"}';
  if exists(select from public.visit_patient(visit,viewer)) then raise exception 'different patient'; end if;
end $$;
SQL
echo 'Concurrency, adjacency and medical data access checks passed.'
