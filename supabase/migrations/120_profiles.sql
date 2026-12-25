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
