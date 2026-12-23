-- Every saved version of a programme (docs/design.md, "Undo and versions"), so
-- a change that went wrong can be taken back days later. The database records
-- them itself: clients can name and delete versions but never write one.

create table public.programme_revisions (
	id uuid primary key default gen_random_uuid(),
	programme_id uuid not null references public.programmes (id) on delete cascade,
	schema_version integer not null,
	body jsonb not null,
	-- A named version is a save point: it's kept until deleted.
	label text
		constraint revision_label_length check (char_length(label) between 1 and 60)
		constraint revision_label_printable check (label !~ '[[:cntrl:]]'),
	created_at timestamptz not null default clock_timestamp()
);

create index programme_revisions_recent
	on public.programme_revisions (programme_id, created_at desc);

-- Records the new version, and lets go of the oldest unnamed ones.
create function private.record_programme_revision() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	insert into public.programme_revisions (programme_id, schema_version, body)
	values (new.id, new.schema_version, new.body);

	delete from public.programme_revisions
	where id in (
		select r.id from public.programme_revisions r
		where r.programme_id = new.id and r.label is null
		order by r.created_at desc
		offset 30
	);
	return null;
end;
$$;

create trigger programmes_record_creation after insert on public.programmes
	for each row execute function private.record_programme_revision();
create trigger programmes_record_save after update on public.programmes
	for each row when (old.body is distinct from new.body)
	execute function private.record_programme_revision();

-- Abuse limit on the versions that aren't let go of.
create function private.limit_named_revisions() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if (
		select count(*) from public.programme_revisions
		where programme_id = new.programme_id and label is not null
	) >= 20 then
		raise exception 'Too many save points; delete one first' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

create trigger programme_revisions_limit_named before update on public.programme_revisions
	for each row when (old.label is null and new.label is not null)
	execute function private.limit_named_revisions();

alter table public.programme_revisions enable row level security;

revoke all on public.programme_revisions from anon, authenticated;
grant select, delete on public.programme_revisions to authenticated;
grant update (label) on public.programme_revisions to authenticated;

-- The subquery is itself subject to the programmes policies.
create policy "owner reads versions" on public.programme_revisions
	for select to authenticated
	using (exists (
		select 1 from public.programmes p
		where p.id = programme_id and p.owner_id = (select auth.uid())
	));

create policy "owner names versions" on public.programme_revisions
	for update to authenticated
	using (exists (
		select 1 from public.programmes p
		where p.id = programme_id and p.owner_id = (select auth.uid())
	))
	with check (exists (
		select 1 from public.programmes p
		where p.id = programme_id and p.owner_id = (select auth.uid())
	));

create policy "owner deletes versions" on public.programme_revisions
	for delete to authenticated
	using (exists (
		select 1 from public.programmes p
		where p.id = programme_id and p.owner_id = (select auth.uid())
	));

-- Programmes saved before versions existed start with the one they have.
insert into public.programme_revisions (programme_id, schema_version, body, created_at)
select id, schema_version, body, updated_at from public.programmes;

revoke execute on function
	private.record_programme_revision(),
	private.limit_named_revisions()
from public, anon;
