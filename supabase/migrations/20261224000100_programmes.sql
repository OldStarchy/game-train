-- Saved programmes (docs/design.md, "Programmes"): games a host prepares in
-- advance. They belong to their author and are kept until deleted; the app
-- validates the body with its programme schema whenever it reads one.

create table public.programmes (
	id uuid primary key default gen_random_uuid(),
	owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
	name text not null
		constraint programme_name_length check (char_length(name) between 1 and 80)
		constraint programme_name_printable check (name !~ '[[:cntrl:]]'),
	schema_version integer not null
		constraint programme_schema_version_range check (schema_version between 1 and 1000),
	body jsonb not null
		constraint programme_body_object check (jsonb_typeof(body) = 'object')
		constraint programme_body_size check (octet_length(body::text) <= 262144),
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);

create index programmes_owner_recent on public.programmes (owner_id, updated_at desc);

create trigger programmes_touch before update on public.programmes
	for each row execute function private.touch_updated_at();

-- Abuse limit: plenty for anyone's own games.
create function private.limit_programmes_per_owner() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if (select count(*) from public.programmes where owner_id = new.owner_id) >= 100 then
		raise exception 'Too many saved programmes; delete one first' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

create trigger programmes_limit_per_owner before insert on public.programmes
	for each row execute function private.limit_programmes_per_owner();

alter table public.programmes enable row level security;

revoke all on public.programmes from anon, authenticated;
grant select, delete on public.programmes to authenticated;
grant insert (name, schema_version, body) on public.programmes to authenticated;
grant update (name, schema_version, body) on public.programmes to authenticated;

create policy "owner reads programmes" on public.programmes
	for select to authenticated
	using (owner_id = (select auth.uid()));

-- Only hosts make programmes; anonymous players can't.
create policy "hosts create programmes" on public.programmes
	for insert to authenticated
	with check (owner_id = (select auth.uid()) and (select public.can_host()));

create policy "owner updates programmes" on public.programmes
	for update to authenticated
	using (owner_id = (select auth.uid()))
	with check (owner_id = (select auth.uid()));

create policy "owner deletes programmes" on public.programmes
	for delete to authenticated
	using (owner_id = (select auth.uid()));
