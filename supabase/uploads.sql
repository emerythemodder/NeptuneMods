-- Neptune uploads: people upload their projects' files straight to Neptune, no GitHub needed.
-- Run this once in Supabase after schema.sql: SQL Editor → New query → paste everything → Run.
-- Running it again later is safe: it only adds what's missing and refreshes the rules.
--
-- What it sets up:
--   • hosted_projects and hosted_versions: project pages and their files. Uploads wait for a
--     moderator; only approved ones are public.
--   • moderators: the accounts that can approve uploads.
--   • Two storage buckets: mod-files (private; downloads go through short-lived links, and only
--     for approved files) and mod-icons (public project icons).
--
-- Afterwards:
--   1. Make yourself a moderator. Put the email you sign in to Neptune with in place of
--      you@example.com, then run this line on its own:
--        insert into public.moderators (user_id) select id from auth.users where email = 'you@example.com';
--   2. Storage → Settings: set "Upload file size limit" to 100 MB (it starts at 50 MB).


-- ───────────── Moderators ─────────────

create table if not exists public.moderators (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

-- No policies on purpose: the list is only changed here in the SQL editor.
alter table public.moderators enable row level security;
revoke all on public.moderators from anon, authenticated;

create or replace function public.is_moderator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.moderators m where m.user_id = auth.uid());
$$;

revoke all on function public.is_moderator() from public;
grant execute on function public.is_moderator() to anon, authenticated;


-- ───────────── Projects and versions ─────────────

create table if not exists public.hosted_projects (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  owner         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  author        text not null check (char_length(author) between 1 and 40),
  title         text not null check (char_length(title) between 2 and 60),
  summary       text not null check (char_length(summary) between 10 and 200),
  description   text not null default '' check (char_length(description) <= 50000),
  type          text not null check (type in (
                  'mods', 'modpacks', 'resourcepacks', 'shaders', 'datapacks', 'plugins', 'worlds',
                  'bedrock-addons', 'bedrock-maps', 'bedrock-texturepacks', 'bedrock-scripts', 'bedrock-skins')),
  loaders       text[] not null default '{}' check (cardinality(loaders) <= 8),
  game_versions text[] not null default '{}' check (cardinality(game_versions) <= 80),
  categories    text[] not null default '{}' check (cardinality(categories) <= 3),
  icon_path     text check (icon_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$'),
  links         jsonb not null default '{}'::jsonb,
  license       text check (char_length(license) <= 60),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note   text check (char_length(review_note) <= 1000),
  downloads     bigint not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists hosted_projects_owner_idx on public.hosted_projects (owner);
create index if not exists hosted_projects_status_idx on public.hosted_projects (status);

create table if not exists public.hosted_versions (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.hosted_projects (id) on delete cascade,
  owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  version_number text not null check (version_number ~ '^[A-Za-z0-9][A-Za-z0-9.+_-]{0,39}$'),
  title          text not null default '' check (char_length(title) <= 80),
  changelog      text not null default '' check (char_length(changelog) <= 20000),
  channel        text not null default 'release' check (channel in ('release', 'beta', 'alpha')),
  game_versions  text[] not null default '{}' check (cardinality(game_versions) <= 80),
  loaders        text[] not null default '{}' check (cardinality(loaders) <= 8),
  file_name      text not null check (file_name ~* '^[A-Za-z0-9._+-]{1,120}\.(jar|zip|mrpack|mcaddon|mcpack|mcworld|mctemplate)$'),
  -- Set by the trigger below: <owner>/<project>/<version>/<file_name> in the mod-files bucket.
  file_path      text not null unique,
  file_size      bigint not null check (file_size between 1 and 104857600),
  sha1           text check (sha1 ~ '^[0-9a-f]{40}$'),
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note    text check (char_length(review_note) <= 1000),
  downloads      bigint not null default 0,
  created_at     timestamptz not null default now(),
  unique (project_id, version_number)
);

create index if not exists hosted_versions_project_idx on public.hosted_versions (project_id, status);
create index if not exists hosted_versions_owner_idx on public.hosted_versions (owner, status);


-- ───────────── Rules the database enforces on every change ─────────────
-- Requests from the website run as the "anon" or "authenticated" role. Moderators, the SQL editor
-- and count_download() (below) skip the limits.

create or replace function public.hosted_projects_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  k text;
  v jsonb;
begin
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.owner := old.owner;
    new.slug := old.slug;
    new.created_at := old.created_at;
  end if;

  if current_user in ('anon', 'authenticated') and not public.is_moderator() then
    if tg_op = 'INSERT' then
      new.owner := auth.uid();
      new.status := 'pending';
      new.review_note := null;
      new.downloads := 0;
      new.created_at := now();
      if (select count(*) from public.hosted_projects p where p.owner = auth.uid() and p.status = 'pending') >= 3 then
        raise exception 'You already have 3 projects waiting for review. Wait until they''re checked.';
      end if;
    else
      new.downloads := old.downloads;
      -- Fixing a rejected project sends it back for review. Approved projects stay approved.
      if old.status = 'rejected' then
        new.status := 'pending';
        new.review_note := null;
      else
        new.status := old.status;
        new.review_note := old.review_note;
      end if;
    end if;
  end if;

  -- Links become buttons on the project page, so only plain https addresses are allowed.
  if jsonb_typeof(new.links) <> 'object' then
    raise exception 'links must be a JSON object';
  end if;
  for k, v in select * from jsonb_each(new.links) loop
    -- (Postgres caps regex repeat counts at 255, hence the separate length check.)
    if k not in ('source', 'issues', 'website', 'discord', 'wiki', 'donate')
       or jsonb_typeof(v) <> 'string'
       or (v #>> '{}') !~ '^https://[^\s"<>]{3,}$'
       or char_length(v #>> '{}') > 308 then
      raise exception 'Links must be https:// addresses (check "%").', k;
    end if;
  end loop;

  if new.icon_path is not null and split_part(new.icon_path, '/', 1) <> new.owner::text then
    raise exception 'The icon must be one you uploaded.';
  end if;

  -- "Updated" means the page changed, not that someone downloaded it.
  if tg_op = 'INSERT' then
    new.updated_at := now();
  elsif (new.title, new.summary, new.description, new.type, new.loaders, new.game_versions,
         new.categories, new.icon_path, new.links, new.license, new.author)
        is distinct from
        (old.title, old.summary, old.description, old.type, old.loaders, old.game_versions,
         old.categories, old.icon_path, old.links, old.license, old.author) then
    new.updated_at := now();
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

drop trigger if exists hosted_projects_guard on public.hosted_projects;
create trigger hosted_projects_guard
  before insert or update on public.hosted_projects
  for each row execute function public.hosted_projects_guard();

create or replace function public.hosted_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if current_user in ('anon', 'authenticated') and not public.is_moderator() then
      new.owner := auth.uid();
      new.status := 'pending';
      new.review_note := null;
      new.downloads := 0;
      new.created_at := now();
      if not exists (select 1 from public.hosted_projects p where p.id = new.project_id and p.owner = auth.uid()) then
        raise exception 'You can only add files to your own projects.';
      end if;
      if (select count(*) from public.hosted_versions x where x.owner = auth.uid() and x.status = 'pending') >= 5 then
        raise exception 'You already have 5 files waiting for review. Wait until they''re checked.';
      end if;
    end if;
    -- The upload goes exactly here, so nobody can point a version at someone else's file.
    new.file_path := new.owner::text || '/' || new.project_id::text || '/' || new.id::text || '/' || new.file_name;
  else
    -- A version's file never changes after upload: a new file means a new version, reviewed again.
    new.id := old.id;
    new.project_id := old.project_id;
    new.owner := old.owner;
    new.version_number := old.version_number;
    new.file_name := old.file_name;
    new.file_path := old.file_path;
    new.file_size := old.file_size;
    new.sha1 := old.sha1;
    new.created_at := old.created_at;
    if current_user in ('anon', 'authenticated') and not public.is_moderator() then
      new.status := old.status;
      new.review_note := old.review_note;
      new.downloads := old.downloads;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists hosted_versions_guard on public.hosted_versions;
create trigger hosted_versions_guard
  before insert or update on public.hosted_versions
  for each row execute function public.hosted_versions_guard();


-- ───────────── Who can read and change what ─────────────

alter table public.hosted_projects enable row level security;
alter table public.hosted_versions enable row level security;

grant select on public.hosted_projects, public.hosted_versions to anon, authenticated;
grant insert, update, delete on public.hosted_projects, public.hosted_versions to authenticated;

drop policy if exists "Approved projects are public" on public.hosted_projects;
create policy "Approved projects are public" on public.hosted_projects
  for select using (status = 'approved' or owner = (select auth.uid()) or (select public.is_moderator()));

drop policy if exists "Create own projects" on public.hosted_projects;
create policy "Create own projects" on public.hosted_projects
  for insert to authenticated with check (owner = (select auth.uid()));

drop policy if exists "Edit own projects" on public.hosted_projects;
create policy "Edit own projects" on public.hosted_projects
  for update to authenticated
  using (owner = (select auth.uid()) or (select public.is_moderator()))
  with check (owner = (select auth.uid()) or (select public.is_moderator()));

drop policy if exists "Delete own projects" on public.hosted_projects;
create policy "Delete own projects" on public.hosted_projects
  for delete to authenticated using (owner = (select auth.uid()) or (select public.is_moderator()));

drop policy if exists "Approved files are public" on public.hosted_versions;
create policy "Approved files are public" on public.hosted_versions
  for select using (
    (status = 'approved' and exists (
      select 1 from public.hosted_projects p where p.id = hosted_versions.project_id and p.status = 'approved'))
    or owner = (select auth.uid())
    or (select public.is_moderator())
  );

drop policy if exists "Add files to own projects" on public.hosted_versions;
create policy "Add files to own projects" on public.hosted_versions
  for insert to authenticated with check (
    owner = (select auth.uid())
    and exists (select 1 from public.hosted_projects p where p.id = hosted_versions.project_id and p.owner = (select auth.uid()))
  );

-- Only moderators edit versions (to approve or reject them); owners delete and re-upload instead.
drop policy if exists "Moderators review files" on public.hosted_versions;
create policy "Moderators review files" on public.hosted_versions
  for update to authenticated using ((select public.is_moderator())) with check ((select public.is_moderator()));

drop policy if exists "Delete own files" on public.hosted_versions;
create policy "Delete own files" on public.hosted_versions
  for delete to authenticated using (owner = (select auth.uid()) or (select public.is_moderator()));


-- ───────────── Download counter ─────────────

create or replace function public.count_download(version_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  pid uuid;
begin
  update public.hosted_versions set downloads = downloads + 1
    where id = version_id and status = 'approved'
    returning project_id into pid;
  if pid is not null then
    update public.hosted_projects set downloads = downloads + 1 where id = pid and status = 'approved';
  end if;
end;
$$;

revoke all on function public.count_download(uuid) from public;
grant execute on function public.count_download(uuid) to anon, authenticated;


-- ───────────── File storage ─────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mod-files', 'mod-files', false, 104857600, array['application/java-archive', 'application/zip'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mod-icons', 'mod-icons', true, 524288, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- A file can be uploaded only by the owner of the version it belongs to, while it waits for review.
create or replace function public.can_upload_mod_file(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.hosted_versions v
    where v.file_path = object_name and v.owner = auth.uid() and v.status = 'pending'
  );
$$;

-- Anyone can download approved files of approved projects; owners and moderators can also open their own.
create or replace function public.can_read_mod_file(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_moderator()
    or split_part(object_name, '/', 1) = auth.uid()::text
    or exists (
      select 1 from public.hosted_versions v
      join public.hosted_projects p on p.id = v.project_id
      where v.file_path = object_name and v.status = 'approved' and p.status = 'approved'
    );
$$;

-- Owners can only remove a file once its version is gone, so a reviewed file can't be swapped.
create or replace function public.can_delete_mod_file(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_moderator()
    or (split_part(object_name, '/', 1) = auth.uid()::text
        and not exists (select 1 from public.hosted_versions v where v.file_path = object_name));
$$;

revoke all on function public.can_upload_mod_file(text), public.can_read_mod_file(text), public.can_delete_mod_file(text) from public;
grant execute on function public.can_upload_mod_file(text), public.can_read_mod_file(text), public.can_delete_mod_file(text) to anon, authenticated;

drop policy if exists "Neptune: download mod files" on storage.objects;
create policy "Neptune: download mod files" on storage.objects
  for select to anon, authenticated using (bucket_id = 'mod-files' and public.can_read_mod_file(name));

drop policy if exists "Neptune: upload mod files" on storage.objects;
create policy "Neptune: upload mod files" on storage.objects
  for insert to authenticated with check (bucket_id = 'mod-files' and public.can_upload_mod_file(name));

drop policy if exists "Neptune: delete mod files" on storage.objects;
create policy "Neptune: delete mod files" on storage.objects
  for delete to authenticated using (bucket_id = 'mod-files' and public.can_delete_mod_file(name));

-- Icons are public images; people manage the ones in their own folder.
drop policy if exists "Neptune: see own icons" on storage.objects;
create policy "Neptune: see own icons" on storage.objects
  for select to authenticated using (
    bucket_id = 'mod-icons' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_moderator())));

drop policy if exists "Neptune: upload icons" on storage.objects;
create policy "Neptune: upload icons" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'mod-icons'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and lower(storage.extension(name)) in ('png', 'jpg', 'jpeg', 'webp', 'gif'));

drop policy if exists "Neptune: delete icons" on storage.objects;
create policy "Neptune: delete icons" on storage.objects
  for delete to authenticated using (
    bucket_id = 'mod-icons' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_moderator())));
