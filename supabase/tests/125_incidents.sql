-- Disposable database only. All fixtures roll back.
begin;
insert into auth.users(id) values
 ('12500000-0000-4000-8000-000000000001'),
 ('12500000-0000-4000-8000-000000000002'),
 ('12500000-0000-4000-8000-000000000003'),
 ('12500000-0000-4000-8000-000000000004');
insert into public.visitors(id,name,hospital,hourly_rate,verified,account_id)
values('12500000-0000-4000-8000-000000000005','Synthetic visitor','Test',50,true,
 '12500000-0000-4000-8000-000000000002');
insert into public.visit_requests(id,visitor_id,patient_id,approved_account_id,requester_name,phone,hospital,visit_date,start_time,status)
values
 ('12500000-0000-4000-8000-000000000006','12500000-0000-4000-8000-000000000005',
  '12500000-0000-4000-8000-000000000001','12500000-0000-4000-8000-000000000002','Test','000000000','Test','2001-01-01','10:00','completed'),
 ('12500000-0000-4000-8000-000000000007','12500000-0000-4000-8000-000000000005',
  '12500000-0000-4000-8000-000000000001',null,'Test','000000000','Test','2001-01-02','10:00','pending'),
 ('12500000-0000-4000-8000-000000000008','12500000-0000-4000-8000-000000000005',
  '12500000-0000-4000-8000-000000000001',null,'Test','000000000','Test','2001-01-03','10:00','cancelled');

do $$
declare client_role text;
begin
  foreach client_role in array array['anon','authenticated','service_role'] loop
    if has_table_privilege(client_role,'public.visit_incident_tickets','SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege(client_role,'public.visit_escrow_holds','SELECT,INSERT,UPDATE,DELETE') then
      raise exception 'Direct incident/hold access: %',client_role;
    end if;
    if client_role <> 'service_role' and (
        has_function_privilege(client_role,'public.submit_visit_incident(uuid,uuid,text,text,text)','EXECUTE')
        or has_function_privilege(client_role,'public.resolve_visit_incident(uuid,uuid,text)','EXECUTE')
        or has_function_privilege(client_role,'public.incident_tickets(uuid,text)','EXECUTE')
        or has_function_privilege(client_role,'public.incident_reportable_visits(uuid,text)','EXECUTE')
        or has_function_privilege(client_role,'public.can_release_visit_escrow(uuid)','EXECUTE')) then
      raise exception 'Direct incident RPC access: %',client_role;
    end if;
  end loop;
end $$;

set role service_role;
do $$
declare
  patient uuid := '12500000-0000-4000-8000-000000000001';
  visitor_account uuid := '12500000-0000-4000-8000-000000000002';
  staff uuid := '12500000-0000-4000-8000-000000000003';
  stranger uuid := '12500000-0000-4000-8000-000000000004';
  booking uuid := '12500000-0000-4000-8000-000000000006';
  pending uuid := '12500000-0000-4000-8000-000000000007';
  cancelled uuid := '12500000-0000-4000-8000-000000000008';
  result jsonb;
  first_ticket uuid;
  second_ticket uuid;
  third_ticket uuid;
begin
  if not public.can_release_visit_escrow(booking) or public.can_release_visit_escrow(pending)
    or public.can_release_visit_escrow(gen_random_uuid()) then
    raise exception 'Initial gate failed'; end if;
  if (select count(*) from public.incident_reportable_visits(patient,'patient')) <> 1
    or (select count(*) from public.incident_reportable_visits(visitor_account,'visitor')) <> 1
    or exists(select from public.incident_reportable_visits(stranger,'patient')) then
    raise exception 'Reportable visit authorization failed'; end if;

  if public.submit_visit_incident(booking,stranger,'patient','mismatch','Unauthorized') ->> 'status' <> 'unavailable'
    or public.submit_visit_incident(booking,stranger,'visitor','mismatch','Unauthorized') ->> 'status' <> 'unavailable'
    or public.submit_visit_incident(pending,patient,'patient','mismatch','Pending visit') ->> 'status' <> 'unavailable'
    or public.submit_visit_incident(cancelled,patient,'patient','mismatch','Cancelled visit') ->> 'status' <> 'unavailable' then
    raise exception 'Unauthorized or ineligible incident accepted'; end if;

  result := public.submit_visit_incident(booking,patient,'patient','mismatch','First test incident');
  if result->>'status' <> 'created' or (result->>'release_blocked')::boolean is not true
    or public.can_release_visit_escrow(booking) then raise exception 'Atomic report/hold failed'; end if;
  first_ticket := (result->>'ticket_id')::uuid;
  if not exists(select from public.incident_reportable_visits(patient,'patient') where has_open_report)
    or exists(select from public.incident_tickets(visitor_account,'visitor'))
    or exists(select from public.incident_tickets(stranger,'patient')) then
    raise exception 'Ticket ownership failed'; end if;
  if public.submit_visit_incident(booking,patient,'patient','mismatch','Duplicate report')->>'status'<>'duplicate'
    then raise exception 'Duplicate accepted'; end if;
  if (select count(*) from public.incident_tickets(staff,'admin')) <> 1 then
    raise exception 'Support ticket missing'; end if;

  result := public.submit_visit_incident(booking,visitor_account,'visitor','inappropriate_behavior','Second test incident');
  if result->>'status'<>'created' then raise exception 'Second participant report failed'; end if;
  second_ticket := (result->>'ticket_id')::uuid;
  result := public.resolve_visit_incident(first_ticket,staff,'First investigation concluded');
  if result->>'status'<>'resolved' or (result->>'release_blocked')::boolean is not true
    or public.can_release_visit_escrow(booking) then raise exception 'Hold released too early'; end if;
  if public.resolve_visit_incident(first_ticket,staff,'Repeated resolution')->>'status'<>'already_resolved' then
    raise exception 'Duplicate resolution accepted'; end if;

  result := public.resolve_visit_incident(second_ticket,staff,'Second investigation concluded');
  if result->>'status'<>'resolved' or (result->>'release_blocked')::boolean is not false
    or not public.can_release_visit_escrow(booking) then raise exception 'Final resolution did not unblock'; end if;
  if not exists(select from public.incident_tickets(patient,'patient')
    where id=first_ticket and status='resolved' and resolution='First investigation concluded' and not release_blocked) then
    raise exception 'Reporter cannot see resolution'; end if;

  result := public.submit_visit_incident(booking,patient,'patient','mismatch','New incident after resolution');
  if result->>'status'<>'created' or public.can_release_visit_escrow(booking) then
    raise exception 'Reopening did not restore the hold'; end if;
  third_ticket := (result->>'ticket_id')::uuid;
  if (select count(*) from public.incident_tickets(staff,'admin')) <> 3 then
    raise exception 'Ticket history not retained'; end if;
  if exists(select from public.incident_tickets(staff,'admin') t where to_jsonb(t) ? 'reporter_id') then
    raise exception 'Reporter identity leaked'; end if;
end $$;
reset role;
rollback;
