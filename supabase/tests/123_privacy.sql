-- Run only from 122_isolated.sh in its disposable database.
begin;
update public.visitors set verified=false where account_id='00000000-0000-0000-0000-000000000002';
set local role service_role;
do $$
declare
  viewer uuid := '00000000-0000-0000-0000-000000000002';
  visit uuid := (select id from public.visit_requests where start_time='23:00');
begin
  if exists(select from public.visit_patient(visit,viewer)) then raise exception 'verification revoked'; end if;
end $$;
rollback;

begin;
insert into auth.users values ('00000000-0000-0000-0000-000000000003');
update public.visitors set account_id='00000000-0000-0000-0000-000000000003'
where account_id='00000000-0000-0000-0000-000000000002';
set local role service_role;
do $$
declare
  visit uuid := (select id from public.visit_requests where start_time='23:00');
begin
  if exists(select from public.visit_patient(visit,'00000000-0000-0000-0000-000000000002'))
    or exists(select from public.visit_patient(visit,'00000000-0000-0000-0000-000000000003'))
  then raise exception 'reassigned visitor'; end if;
end $$;
rollback;

begin;
set local role service_role;
do $$
declare
  viewer uuid := '00000000-0000-0000-0000-000000000002';
  visit uuid := (select id from public.visit_requests where start_time='23:00');
  cutoff timestamp := timezone('Asia/Jerusalem',now()) - interval '2 hours';
begin
  if not exists(select from public.visit_patient(visit,viewer)) then raise exception 'missing control'; end if;
  update public.visit_requests set visit_date=cutoff::date, start_time=cutoff::time where id=visit;
  if exists(select from public.visit_patient(visit,viewer)) then raise exception 'access at exact end'; end if;
  update public.visit_requests set visit_date=cutoff::date - 1 where id=visit;
  if exists(select from public.visit_patient(visit,viewer)) then raise exception 'access after expiry'; end if;
end $$;
rollback;
