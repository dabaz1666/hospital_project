-- Run only on a disposable database with schema.sql loaded. Rolls back all fixtures.
begin;
insert into auth.users(id) values
 ('12400000-0000-4000-8000-000000000001'), ('12400000-0000-4000-8000-000000000002');
insert into public.visitors(id,name,hospital,hourly_rate,verified,account_id)
values ('12400000-0000-4000-8000-000000000003','Synthetic visitor','Test Hospital',50,true,
        '12400000-0000-4000-8000-000000000002');
insert into public.visit_requests(id,visitor_id,patient_id,requester_name,phone,hospital,visit_date,start_time,status)
values
 ('12400000-0000-4000-8000-000000000004','12400000-0000-4000-8000-000000000003','12400000-0000-4000-8000-000000000001','Test','000000000','Test Hospital','2001-01-01','10:00','confirmed'),
 ('12400000-0000-4000-8000-000000000005','12400000-0000-4000-8000-000000000003','12400000-0000-4000-8000-000000000001','Test','000000000','Test Hospital','2001-01-02','10:00','completed'),
 ('12400000-0000-4000-8000-000000000006','12400000-0000-4000-8000-000000000003','12400000-0000-4000-8000-000000000001','Test','000000000','Test Hospital','2001-01-03','10:00','cancelled');
do $$
declare client_role text;
begin
  foreach client_role in array array['anon','authenticated'] loop
    if has_table_privilege(client_role,'public.visit_reviews','SELECT,INSERT,UPDATE,DELETE')
      or has_function_privilege(client_role,'public.submit_visit_review(uuid,uuid,integer,text)','EXECUTE')
      or has_function_privilege(client_role,'public.visitor_review_profile(uuid,uuid,text)','EXECUTE')
      or has_function_privilege(client_role,'public.complete_visit(uuid)','EXECUTE')
      or has_function_privilege(client_role,'public.reviewable_visits(uuid)','EXECUTE')
    then raise exception 'unauthorized direct access: %',client_role; end if;
  end loop;
end $$;
set role service_role;
do $$
declare
  patient uuid := '12400000-0000-4000-8000-000000000001';
  visitor_account uuid := '12400000-0000-4000-8000-000000000002';
  visitor uuid := '12400000-0000-4000-8000-000000000003';
  first_visit uuid := '12400000-0000-4000-8000-000000000004';
  second_visit uuid := '12400000-0000-4000-8000-000000000005';
  cancelled uuid := '12400000-0000-4000-8000-000000000006';
  profile jsonb;
begin
  if public.submit_visit_review(first_visit,patient,5,'') ->> 'status' <> 'unavailable'
    then raise exception 'confirmed visit accepted'; end if;
  if not exists(select from public.complete_visit(first_visit))
    then raise exception 'complete failed'; end if;
  if exists(select from public.complete_visit(cancelled))
    then raise exception 'cancelled visit completed'; end if;
  if public.submit_visit_review(first_visit,visitor_account,5,'') ->> 'status' <> 'unavailable'
    then raise exception 'wrong reviewer accepted'; end if;
  if public.submit_visit_review(first_visit,patient,5,'one') ->> 'status' <> 'created'
    then raise exception 'first review failed'; end if;
  if public.submit_visit_review(first_visit,patient,1,'duplicate') ->> 'status' <> 'duplicate'
    then raise exception 'duplicate accepted'; end if;
  if public.submit_visit_review(second_visit,patient,3,'two') ->> 'status' <> 'created'
    then raise exception 'second review failed'; end if;
  profile := public.visitor_review_profile(visitor,null,'rating_low');
  if (profile->>'average_rating')::numeric <> 4 or (profile->>'review_count')::int <> 2
    or (profile->'reviews'->0->>'rating')::int <> 3
    then raise exception 'incorrect average/sort'; end if;
  if (profile->'reviews'->0) ? 'visit_id' or (profile->'reviews'->0) ? 'patient_id'
    then raise exception 'private metadata leaked'; end if;
  if public.visitor_review_profile(null,visitor_account,'rating_high')->'reviews'->0->>'rating' <> '5'
    then raise exception 'own profile sort failed'; end if;
  if (select count(*) from public.reviewable_visits(patient) where reviewed) <> 2
    then raise exception 'eligibility/duplicate state wrong'; end if;
  if (select rating from public.visitors where id=visitor) <> 4
    then raise exception 'directory rating not updated'; end if;
end $$;
reset role;
rollback;
