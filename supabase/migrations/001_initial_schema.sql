-- Christmas Together: secure foundation (Supabase / PostgreSQL)
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  phone text,
  phone_verified_at timestamptz,
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create table if not exists public.family_members (
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('funding_host','member','organiser','assistant_organiser','delegated_admin')),
  status text not null default 'active' check (status in ('active','pending','suspended','left')),
  joined_at timestamptz not null default now(),
  primary key (family_id,user_id)
);
create unique index if not exists one_funding_host_per_family
  on public.family_members(family_id) where role='funding_host' and status='active';

create table if not exists public.family_invitations (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid not null references auth.users(id),
  expires_at timestamptz not null,
  max_uses integer not null default 1 check (max_uses between 1 and 50),
  uses integer not null default 0 check (uses >= 0),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.annual_events (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  event_year integer not null check (event_year between 2000 and 2200),
  event_name text not null default 'Christmas',
  event_date timestamptz,
  location text,
  status text not null default 'planning' check (status in ('planning','published','completed','cancelled')),
  created_at timestamptz not null default now(),
  unique(family_id,event_year)
);

create table if not exists public.event_schedule (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.annual_events(id) on delete cascade,
  title text not null,
  details text,
  starts_at timestamptz,
  ends_at timestamptz,
  location text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.annual_events(id) on delete cascade,
  title text not null,
  body text not null,
  author_id uuid not null default auth.uid() references auth.users(id),
  published_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.attendance (
  event_id uuid not null references public.annual_events(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id),
  response text not null check (response in ('yes','no','unsure')),
  guest_count integer not null default 0 check (guest_count between 0 and 20),
  updated_at timestamptz not null default now(),
  primary key(event_id,user_id)
);

create table if not exists public.contributions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.annual_events(id) on delete cascade,
  title text not null,
  category text not null default 'other',
  quantity text,
  brought_by uuid references auth.users(id),
  notes text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.wishlists (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.annual_events(id) on delete cascade,
  owner_id uuid not null references auth.users(id),
  visibility text not null default 'assigned_buyer' check (visibility in ('private','assigned_buyer','family')),
  created_at timestamptz not null default now(),
  unique(event_id,owner_id)
);

create table if not exists public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  wishlist_id uuid not null references public.wishlists(id) on delete cascade,
  title text not null,
  product_url text,
  image_path text,
  estimated_price numeric(10,2) check (estimated_price is null or estimated_price >= 0),
  notes text,
  priority integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  family_id uuid references public.families(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.is_family_member(fid uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.family_members m where m.family_id=fid and m.user_id=auth.uid() and m.status='active') $$;

create or replace function public.is_family_host(fid uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.family_members m where m.family_id=fid and m.user_id=auth.uid() and m.role='funding_host' and m.status='active') $$;

create or replace function public.is_event_member(eid uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.annual_events e join public.family_members m on m.family_id=e.family_id where e.id=eid and m.user_id=auth.uid() and m.status='active') $$;

create or replace function public.create_family(family_name text)
returns uuid language plpgsql security definer set search_path=public
as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if char_length(trim(family_name)) < 2 or char_length(trim(family_name)) > 80 then raise exception 'Family name must be 2–80 characters'; end if;
  insert into public.families(name,created_by) values(trim(family_name),auth.uid()) returning id into new_id;
  insert into public.family_members(family_id,user_id,role) values(new_id,auth.uid(),'funding_host');
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id) values(new_id,auth.uid(),'family.created','family',new_id::text);
  return new_id;
end $$;

create or replace function public.create_family_invite(fid uuid, invite_token text, valid_until timestamptz, allowed_uses integer default 1)
returns uuid language plpgsql security definer set search_path=public
as $$
declare invite_id uuid;
begin
  if not public.is_family_host(fid) then raise exception 'Funding Host permission required'; end if;
  if length(invite_token) < 32 then raise exception 'Invite token is too short'; end if;
  if valid_until <= now() or valid_until > now() + interval '30 days' then raise exception 'Invite expiry must be within 30 days'; end if;
  insert into public.family_invitations(family_id,token_hash,created_by,expires_at,max_uses)
  values(fid,encode(digest(invite_token,'sha256'),'hex'),auth.uid(),valid_until,allowed_uses) returning id into invite_id;
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id) values(fid,auth.uid(),'invite.created','invitation',invite_id::text);
  return invite_id;
end $$;

create or replace function public.accept_family_invite(invite_token text)
returns uuid language plpgsql security definer set search_path=public
as $$
declare inv public.family_invitations%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into inv from public.family_invitations
  where token_hash=encode(digest(invite_token,'sha256'),'hex')
  for update;
  if not found or inv.revoked_at is not null or inv.expires_at <= now() or inv.uses >= inv.max_uses then raise exception 'Invitation is invalid or expired'; end if;
  insert into public.family_members(family_id,user_id,role,status)
  values(inv.family_id,auth.uid(),'member','pending')
  on conflict(family_id,user_id) do nothing;
  update public.family_invitations set uses=uses+1 where id=inv.id;
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id) values(inv.family_id,auth.uid(),'invite.accepted','invitation',inv.id::text);
  return inv.family_id;
end $$;

alter table public.profiles enable row level security;
alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.family_invitations enable row level security;
alter table public.annual_events enable row level security;
alter table public.event_schedule enable row level security;
alter table public.announcements enable row level security;
alter table public.attendance enable row level security;
alter table public.contributions enable row level security;
alter table public.wishlists enable row level security;
alter table public.wishlist_items enable row level security;
alter table public.audit_log enable row level security;

create policy "profile owner read" on public.profiles for select using(id=auth.uid());
create policy "profile owner insert" on public.profiles for insert with check(id=auth.uid());
create policy "profile owner update" on public.profiles for update using(id=auth.uid()) with check(id=auth.uid());

create policy "family members read family" on public.families for select using(public.is_family_member(id));
create policy "family hosts update family" on public.families for update using(public.is_family_host(id)) with check(public.is_family_host(id));
create policy "members read membership" on public.family_members for select using(public.is_family_member(family_id));
create policy "host manage membership" on public.family_members for all using(public.is_family_host(family_id)) with check(public.is_family_host(family_id));
create policy "host read invites" on public.family_invitations for select using(public.is_family_host(family_id));
create policy "host manage invites" on public.family_invitations for all using(public.is_family_host(family_id)) with check(public.is_family_host(family_id));
create policy "members read annual events" on public.annual_events for select using(public.is_family_member(family_id));
create policy "host manage annual events" on public.annual_events for all using(public.is_family_host(family_id)) with check(public.is_family_host(family_id));
create policy "members read schedule" on public.event_schedule for select using(public.is_event_member(event_id));
create policy "hosts manage schedule" on public.event_schedule for all using(exists(select 1 from public.annual_events e where e.id=event_id and public.is_family_host(e.family_id))) with check(exists(select 1 from public.annual_events e where e.id=event_id and public.is_family_host(e.family_id)));
create policy "members read announcements" on public.announcements for select using(public.is_event_member(event_id) and (published_at is not null or exists(select 1 from public.annual_events e where e.id=event_id and public.is_family_host(e.family_id))));
create policy "members create announcements" on public.announcements for insert with check(public.is_event_member(event_id) and author_id=auth.uid());
create policy "hosts moderate announcements" on public.announcements for all using(exists(select 1 from public.annual_events e where e.id=event_id and public.is_family_host(e.family_id))) with check(exists(select 1 from public.annual_events e where e.id=event_id and public.is_family_host(e.family_id)));
create policy "members read attendance" on public.attendance for select using(public.is_event_member(event_id));
create policy "member manage own attendance" on public.attendance for all using(user_id=auth.uid() and public.is_event_member(event_id)) with check(user_id=auth.uid() and public.is_event_member(event_id));
create policy "members read contributions" on public.contributions for select using(public.is_event_member(event_id));
create policy "members create contributions" on public.contributions for insert with check(public.is_event_member(event_id) and created_by=auth.uid());
create policy "owners and host manage contributions" on public.contributions for all using(created_by=auth.uid() or exists(select 1 from public.annual_events e where e.id=event_id and public.is_family_host(e.family_id))) with check(public.is_event_member(event_id));
create policy "wishlist owner read" on public.wishlists for select using(owner_id=auth.uid() or (visibility='family' and public.is_event_member(event_id)));
create policy "wishlist owner manage" on public.wishlists for all using(owner_id=auth.uid()) with check(owner_id=auth.uid() and public.is_event_member(event_id));
create policy "wishlist items owner access" on public.wishlist_items for all using(exists(select 1 from public.wishlists w where w.id=wishlist_id and w.owner_id=auth.uid())) with check(exists(select 1 from public.wishlists w where w.id=wishlist_id and w.owner_id=auth.uid()));
create policy "hosts read audit log" on public.audit_log for select using(family_id is not null and public.is_family_host(family_id));
create policy "authenticated insert audit log" on public.audit_log for insert with check(actor_id=auth.uid() and (family_id is null or public.is_family_member(family_id)));

grant execute on function public.create_family(text) to authenticated;
grant execute on function public.create_family_invite(uuid,text,timestamptz,integer) to authenticated;
grant execute on function public.accept_family_invite(text) to authenticated;
