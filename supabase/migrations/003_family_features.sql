-- Christmas Together: roles, organiser draw, Kris Kringle, budget, photos, notifications.
-- Run after 001 and 002. Safe to run more than once.
-- If you ever re-run 002, run this file again afterwards.
begin;

-- =============== Tables and columns ===============
alter table public.family_members add column if not exists admin_until timestamptz;
alter table public.family_members add column if not exists draw_eligible boolean not null default true;
alter table public.wishlist_items add column if not exists alternative text;

create table if not exists public.platform_owners (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
create table if not exists public.event_roles (
  event_id uuid primary key references public.annual_events(id) on delete cascade,
  organiser_id uuid not null references auth.users(id),
  assistant_id uuid not null references auth.users(id),
  drawn_by uuid references auth.users(id),
  drawn_at timestamptz not null default now(),
  overridden boolean not null default false,
  check (organiser_id <> assistant_id)
);
create table if not exists public.gift_exchanges (
  event_id uuid primary key references public.annual_events(id) on delete cascade,
  budget numeric(8,2) check (budget is null or budget >= 0),
  drawn_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create table if not exists public.gift_participants (
  event_id uuid not null references public.gift_exchanges(event_id) on delete cascade,
  user_id uuid not null references auth.users(id),
  primary key (event_id, user_id)
);
create table if not exists public.gift_exclusions (
  event_id uuid not null references public.gift_exchanges(event_id) on delete cascade,
  first_id uuid not null references auth.users(id),
  second_id uuid not null references auth.users(id),
  primary key (event_id, first_id, second_id),
  check (first_id <> second_id)
);
create table if not exists public.gift_assignments (
  event_id uuid not null references public.gift_exchanges(event_id) on delete cascade,
  giver_id uuid not null references auth.users(id),
  receiver_id uuid not null references auth.users(id),
  status text not null default 'todo' check (status in ('todo','bought','delivered')),
  primary key (event_id, giver_id),
  unique (event_id, receiver_id),
  check (giver_id <> receiver_id)
);
create table if not exists public.money_entries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.annual_events(id) on delete cascade,
  kind text not null check (kind in ('contribution','expense')),
  title text not null check (char_length(title) between 1 and 100),
  amount_cents integer not null check (amount_cents between 1 and 100000000),
  member_id uuid references auth.users(id),
  paid boolean not null default false,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.annual_events(id) on delete cascade,
  path text not null unique,
  caption text check (char_length(caption) <= 200),
  uploaded_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  page text not null default 'home',
  created_at timestamptz not null default now(),
  read_at timestamptz
);

-- =============== Permission helpers ===============
create or replace function public.is_platform_owner()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.platform_owners o where o.user_id=auth.uid()) $$;

-- Funding Host, or a delegated administrator whose time has not run out.
create or replace function public.is_family_admin(fid uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.family_members m where m.family_id=fid and m.user_id=auth.uid() and m.status='active'
  and (m.role='funding_host' or (m.role='delegated_admin' and m.admin_until > now()))) $$;

-- Admins, plus that year's organiser and assistant.
create or replace function public.can_manage_event(eid uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.annual_events e where e.id=eid and (
  public.is_family_admin(e.family_id) or (public.is_family_member(e.family_id) and exists(
    select 1 from public.event_roles r where r.event_id=e.id and auth.uid() in (r.organiser_id, r.assistant_id))))) $$;

-- =============== Notifications (written only by the database) ===============
create or replace function public.push_notice(fid uuid, message text, target text, only_user uuid default null, admins_only boolean default false)
returns void language sql security definer set search_path=public as $$
  insert into public.notifications(family_id,user_id,title,page)
  select fid, m.user_id, left(message,200), target from public.family_members m
  where m.family_id=fid and m.status='active' and m.user_id is distinct from auth.uid()
    and (only_user is null or m.user_id=only_user)
    and (not admins_only or m.role='funding_host' or (m.role='delegated_admin' and m.admin_until > now()))
$$;

create or replace function public.notice_membership()
returns trigger language plpgsql security definer set search_path=public as $$
declare who text := coalesce((select p.display_name from public.profiles p where p.id=new.user_id),'Someone');
        was text;
begin
  if tg_op='UPDATE' then was := old.status; end if;
  if new.status='pending' and was is distinct from 'pending' then
    perform public.push_notice(new.family_id, who || ' asked to join the family', 'members', null, true);
  elsif new.status='active' and was='pending' then
    perform public.push_notice(new.family_id, 'You have been approved. Welcome!', 'home', new.user_id);
  end if;
  return null;
end $$;
drop trigger if exists notice_membership on public.family_members;
create trigger notice_membership after insert or update of status on public.family_members
  for each row execute function public.notice_membership();

create or replace function public.notice_announcement()
returns trigger language plpgsql security definer set search_path=public as $$
declare fid uuid := (select e.family_id from public.annual_events e where e.id=new.event_id);
        was timestamptz;
begin
  if tg_op='UPDATE' then was := old.published_at; end if;
  if new.published_at is not null and was is null then
    perform public.push_notice(fid, 'New family update: ' || new.title, 'updates');
  elsif tg_op='INSERT' and new.published_at is null then
    perform public.push_notice(fid, 'An update is waiting for approval: ' || new.title, 'updates', null, true);
  end if;
  return null;
end $$;
drop trigger if exists notice_announcement on public.announcements;
create trigger notice_announcement after insert or update of published_at on public.announcements
  for each row execute function public.notice_announcement();

create or replace function public.notice_event()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if old.event_date is distinct from new.event_date or old.location is distinct from new.location then
    perform public.push_notice(new.family_id, 'The date or place for Christmas ' || new.event_year || ' changed', 'home');
  end if;
  return null;
end $$;
drop trigger if exists notice_event on public.annual_events;
create trigger notice_event after update of event_date, location on public.annual_events
  for each row execute function public.notice_event();

-- =============== People, delegated administrators, invitations ===============
create or replace function public.family_people(fid uuid)
returns table(user_id uuid, display_name text, role text, status text, admin_until timestamptz, draw_eligible boolean)
language sql stable security definer set search_path=public as $$
  select m.user_id, coalesce(nullif(p.display_name,''),'Family member'),
    case when m.role='delegated_admin' and (m.admin_until is null or m.admin_until <= now()) then 'member' else m.role end,
    m.status,
    case when m.role='delegated_admin' and m.admin_until > now() then m.admin_until end,
    m.draw_eligible
  from public.family_members m left join public.profiles p on p.id=m.user_id
  where m.family_id=fid and public.is_family_member(fid)
    and (m.status='active' or (m.status='pending' and public.is_family_admin(fid)))
  order by (m.role='funding_host') desc, m.joined_at
$$;

-- days = 0 removes the role.
create or replace function public.set_delegated_admin(fid uuid, member_id uuid, days integer)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_family_host(fid) then raise exception 'Funding Host permission required'; end if;
  if days is null or days < 0 or days > 90 then raise exception 'Choose between 1 and 90 days'; end if;
  update public.family_members m set role = case when days=0 then 'member' else 'delegated_admin' end,
      admin_until = case when days=0 then null else now() + make_interval(days => days) end
    where m.family_id=fid and m.user_id=member_id and m.status='active' and m.role<>'funding_host';
  if not found then raise exception 'Pick an active family member other than the Host'; end if;
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id,details)
    values(fid,auth.uid(),case when days=0 then 'admin.revoked' else 'admin.granted' end,'user',member_id::text,jsonb_build_object('days',days));
  if days > 0 then perform public.push_notice(fid, 'You are a temporary administrator for ' || days || case when days=1 then ' day' else ' days' end, 'members', member_id); end if;
end $$;

create or replace function public.approve_member(fid uuid, member_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_family_admin(fid) then raise exception 'Administrator permission required'; end if;
  update public.family_members m set status='active', role='member', admin_until=null, joined_at=now()
    where m.family_id=fid and m.user_id=member_id and m.status='pending';
  if not found then raise exception 'No pending request for that person'; end if;
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id) values(fid,auth.uid(),'member.approved','user',member_id::text);
end $$;

-- Host removes anyone but themself; delegated admins may only decline requests; anyone may leave.
create or replace function public.remove_member(fid uuid, member_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare host boolean := public.is_family_host(fid); admin boolean := public.is_family_admin(fid);
begin
  if auth.uid() is null or not (admin or member_id = auth.uid()) then raise exception 'Funding Host permission required'; end if;
  update public.family_members m set status='left', role='member', admin_until=null
    where m.family_id=fid and m.user_id=member_id and m.role<>'funding_host' and m.status in ('active','pending')
      and (host or member_id=auth.uid() or m.status='pending');
  if not found then raise exception 'That person cannot be removed'; end if;
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id) values(fid,auth.uid(),'member.removed','user',member_id::text);
end $$;

create or replace function public.create_family_invite(fid uuid, valid_days integer default 7, allowed_uses integer default 1)
returns text language plpgsql security definer set search_path=public as $$
declare code text := replace(gen_random_uuid()::text,'-',''); invite_id uuid;
begin
  if not public.is_family_admin(fid) then raise exception 'Administrator permission required'; end if;
  if valid_days is null or valid_days < 1 or valid_days > 30 then raise exception 'Invite expiry must be 1 to 30 days'; end if;
  insert into public.family_invitations(family_id,token_hash,created_by,expires_at,max_uses)
  values(fid, encode(sha256(convert_to(code,'UTF8')),'hex'), auth.uid(), now() + make_interval(days => valid_days), allowed_uses)
  returning id into invite_id;
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id) values(fid,auth.uid(),'invite.created','invitation',invite_id::text);
  return code;
end $$;

-- =============== Platform Owner ===============
create or replace function public.platform_families()
returns table(family_id uuid, name text, host_name text, members integer)
language sql stable security definer set search_path=public as $$
  select f.id, f.name, coalesce(p.display_name,'No host'),
    (select count(*)::integer from public.family_members m where m.family_id=f.id and m.status='active')
  from public.families f
  left join public.family_members h on h.family_id=f.id and h.role='funding_host' and h.status='active'
  left join public.profiles p on p.id=h.user_id
  where public.is_platform_owner() order by f.created_at
$$;

create or replace function public.platform_members(fid uuid)
returns table(user_id uuid, display_name text, role text)
language sql stable security definer set search_path=public as $$
  select m.user_id, coalesce(nullif(p.display_name,''),'Family member'), m.role
  from public.family_members m left join public.profiles p on p.id=m.user_id
  where m.family_id=fid and m.status='active' and public.is_platform_owner() order by m.joined_at
$$;

create or replace function public.platform_set_host(fid uuid, member_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare old_host uuid;
begin
  if not public.is_platform_owner() then raise exception 'Platform Owner permission required'; end if;
  perform 1 from public.families f where f.id=fid for update;
  if not exists(select 1 from public.family_members m where m.family_id=fid and m.user_id=member_id and m.status='active')
    then raise exception 'Pick an active member of that family'; end if;
  select m.user_id into old_host from public.family_members m where m.family_id=fid and m.role='funding_host' and m.status='active';
  update public.family_members m set role='member' where m.family_id=fid and m.role='funding_host';
  update public.family_members m set role='funding_host', admin_until=null where m.family_id=fid and m.user_id=member_id;
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id,details)
    values(fid,auth.uid(),'platform.host_changed','user',member_id::text,jsonb_build_object('previous_host',old_host));
  perform public.push_notice(fid, 'You are now the Funding Host', 'host', member_id);
end $$;

-- =============== Organiser and assistant draw ===============
create or replace function public.set_draw_eligible(fid uuid, member_id uuid, eligible boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_family_host(fid) then raise exception 'Funding Host permission required'; end if;
  update public.family_members m set draw_eligible=eligible where m.family_id=fid and m.user_id=member_id and m.status='active';
  if not found then raise exception 'That person is not an active member'; end if;
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id,details)
    values(fid,auth.uid(),'draw.eligibility','user',member_id::text,jsonb_build_object('eligible',eligible));
end $$;

create or replace function public.run_organiser_draw(fid uuid, yr integer)
returns void language plpgsql security definer set search_path=public as $$
declare eid uuid; last_org uuid; last_asst uuid; org uuid; asst uuid;
begin
  if not public.is_family_host(fid) then raise exception 'Funding Host permission required'; end if;
  perform 1 from public.families f where f.id=fid for update; -- one draw at a time
  eid := public.current_event(fid, yr);
  if exists(select 1 from public.event_roles r where r.event_id=eid) then raise exception 'The % draw has already been done', yr; end if;
  if exists(select 1 from public.event_roles r join public.annual_events e on e.id=r.event_id where e.family_id=fid and e.event_year > yr)
    then raise exception 'A later year has already been drawn'; end if;
  select r.organiser_id, r.assistant_id into last_org, last_asst
    from public.event_roles r join public.annual_events e on e.id=r.event_id
    where e.family_id=fid and e.event_year < yr order by e.event_year desc limit 1;

  -- Last time's assistant steps up, if still eligible. Otherwise draw, never last time's organiser.
  select m.user_id into org from public.family_members m
    where m.family_id=fid and m.status='active' and m.draw_eligible and m.user_id is distinct from last_org
    order by (m.user_id = last_asst) desc nulls last, gen_random_uuid() limit 1;
  -- The assistant avoids last time's organiser when anyone else is available.
  select m.user_id into asst from public.family_members m
    where m.family_id=fid and m.status='active' and m.draw_eligible and m.user_id is distinct from org
    order by (m.user_id is not distinct from last_org), gen_random_uuid() limit 1;
  if org is null or asst is null then
    raise exception 'The draw needs at least two eligible people, and last time''s organiser cannot go again';
  end if;

  insert into public.event_roles(event_id,organiser_id,assistant_id,drawn_by) values(eid,org,asst,auth.uid());
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id,details)
    values(fid,auth.uid(),'roles.drawn','event',eid::text,jsonb_build_object('year',yr,'organiser',org,'assistant',asst));
  perform public.push_notice(fid, 'You are organising Christmas ' || yr, 'roles', org);
  perform public.push_notice(fid, 'You are the assistant organiser for Christmas ' || yr, 'roles', asst);
  insert into public.notifications(family_id,user_id,title,page)
    select fid, m.user_id, 'The ' || yr || ' organisers have been drawn', 'roles' from public.family_members m
    where m.family_id=fid and m.status='active' and m.user_id not in (org, asst, auth.uid());
end $$;

-- Host override: may break the rotation or exclusions, so a reason is required and recorded.
create or replace function public.set_organisers(fid uuid, yr integer, organiser uuid, assistant uuid, reason text)
returns void language plpgsql security definer set search_path=public as $$
declare eid uuid; last_org uuid; last_asst uuid;
begin
  if not public.is_family_host(fid) then raise exception 'Funding Host permission required'; end if;
  if char_length(trim(coalesce(reason,''))) < 3 then raise exception 'Give a short reason for the change'; end if;
  if organiser is null or assistant is null or organiser = assistant then raise exception 'Choose two different people'; end if;
  if (select count(*) from public.family_members m where m.family_id=fid and m.status='active' and m.user_id in (organiser,assistant)) <> 2
    then raise exception 'Both people must be active members'; end if;
  perform 1 from public.families f where f.id=fid for update;
  eid := public.current_event(fid, yr);
  select r.organiser_id, r.assistant_id into last_org, last_asst from public.event_roles r where r.event_id=eid;
  insert into public.event_roles(event_id,organiser_id,assistant_id,drawn_by,overridden) values(eid,organiser,assistant,auth.uid(),true)
    on conflict(event_id) do update set organiser_id=excluded.organiser_id, assistant_id=excluded.assistant_id,
      drawn_by=excluded.drawn_by, drawn_at=now(), overridden=true;
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id,details)
    values(fid,auth.uid(),'roles.overridden','event',eid::text,jsonb_build_object('year',yr,'organiser',organiser,'assistant',assistant,
      'previous_organiser',last_org,'previous_assistant',last_asst,'reason',trim(reason)));
  -- Only tell people whose job actually changed.
  if organiser is distinct from last_org then perform public.push_notice(fid, 'You are organising Christmas ' || yr, 'roles', organiser); end if;
  if assistant is distinct from last_asst then perform public.push_notice(fid, 'You are the assistant organiser for Christmas ' || yr, 'roles', assistant); end if;
end $$;

create or replace function public.role_history(fid uuid)
returns table(event_year integer, organiser_id uuid, assistant_id uuid, organiser_name text, assistant_name text, overridden boolean)
language sql stable security definer set search_path=public as $$
  select e.event_year, r.organiser_id, r.assistant_id,
    coalesce(o.display_name,'Former member'), coalesce(a.display_name,'Former member'), r.overridden
  from public.event_roles r join public.annual_events e on e.id=r.event_id
  left join public.profiles o on o.id=r.organiser_id left join public.profiles a on a.id=r.assistant_id
  where e.family_id=fid and public.is_family_member(fid) order by e.event_year desc
$$;

-- =============== Food and bringing: claim an open item ===============
create or replace function public.claim_contribution(cid uuid, claim boolean)
returns void language plpgsql security definer set search_path=public as $$
declare item public.contributions%rowtype;
begin
  select * into item from public.contributions c where c.id=cid for update;
  if not found or not public.is_event_member(item.event_id) then raise exception 'Item not found'; end if;
  if claim then
    -- Something claimed by a person who has since left is open again.
    if item.brought_by is not null and item.brought_by <> auth.uid() and exists(
        select 1 from public.annual_events e join public.family_members m on m.family_id=e.family_id
        where e.id=item.event_id and m.user_id=item.brought_by and m.status='active')
      then raise exception 'Someone is already bringing that'; end if;
    update public.contributions c set brought_by=auth.uid() where c.id=cid;
  else
    if item.brought_by is distinct from auth.uid() then raise exception 'You are not bringing that'; end if;
    update public.contributions c set brought_by=null where c.id=cid;
  end if;
end $$;

-- =============== Kris Kringle ===============
create or replace function public.save_gift_exchange(fid uuid, yr integer, budget numeric)
returns void language plpgsql security definer set search_path=public as $$
declare eid uuid;
begin
  if not public.is_family_host(fid) then raise exception 'Funding Host permission required'; end if;
  eid := public.current_event(fid, yr);
  if exists(select 1 from public.gift_exchanges x where x.event_id=eid) then
    update public.gift_exchanges x set budget=save_gift_exchange.budget where x.event_id=eid;
  else
    insert into public.gift_exchanges(event_id,budget,created_by) values(eid,save_gift_exchange.budget,auth.uid());
    insert into public.gift_participants(event_id,user_id)
      select eid, m.user_id from public.family_members m where m.family_id=fid and m.status='active';
    insert into public.audit_log(family_id,actor_id,action,target_type,target_id) values(fid,auth.uid(),'gift.created','event',eid::text);
  end if;
end $$;

-- Locks the exchange and checks it can still be edited.
create or replace function public.gift_setup_check(eid uuid)
returns void language plpgsql security definer set search_path=public as $$
declare drawn timestamptz;
begin
  if not public.is_event_host(eid) then raise exception 'Funding Host permission required'; end if;
  select x.drawn_at into drawn from public.gift_exchanges x where x.event_id=eid for update;
  if not found then raise exception 'Set up the gift exchange first'; end if;
  if drawn is not null then raise exception 'Names are already drawn. Reset the draw to make changes.'; end if;
end $$;

create or replace function public.set_gift_participant(eid uuid, member_id uuid, joining boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  perform public.gift_setup_check(eid);
  if joining then
    if not exists(select 1 from public.annual_events e join public.family_members m on m.family_id=e.family_id
        where e.id=eid and m.user_id=member_id and m.status='active') then raise exception 'That person is not an active member'; end if;
    insert into public.gift_participants(event_id,user_id) values(eid,member_id) on conflict do nothing;
  else
    delete from public.gift_participants p where p.event_id=eid and p.user_id=member_id;
  end if;
end $$;

create or replace function public.set_gift_exclusion(eid uuid, one uuid, two uuid, excluded boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  perform public.gift_setup_check(eid);
  if one is null or two is null or one = two then raise exception 'Choose two different people'; end if;
  if excluded then
    insert into public.gift_exclusions(event_id,first_id,second_id) values(eid,least(one,two),greatest(one,two)) on conflict do nothing;
  else
    delete from public.gift_exclusions x where x.event_id=eid and x.first_id=least(one,two) and x.second_id=greatest(one,two);
  end if;
end $$;

-- Names are drawn here, on the server. Either everyone gets a valid person or nothing is saved.
create or replace function public.run_gift_draw(eid uuid)
returns void language plpgsql security definer set search_path=public as $$
declare
  people uuid[]; receivers uuid[]; n integer; good boolean := false;
  giver_of integer[]; gets integer[]; found_from integer[]; seen boolean[]; queue integer[];
  head integer; u integer; r integer; free_r integer; prev integer;
begin
  perform public.gift_setup_check(eid);
  select coalesce(array_agg(p.user_id order by gen_random_uuid()),'{}') into people
    from public.gift_participants p join public.annual_events e on e.id=p.event_id
    join public.family_members m on m.family_id=e.family_id and m.user_id=p.user_id and m.status='active'
    where p.event_id=eid;
  n := coalesce(array_length(people,1),0);
  if n < 3 then raise exception 'Add at least three people before drawing'; end if;

  -- First try plain random shuffles.
  for attempt in 1..200 loop
    select array_agg(t.person order by gen_random_uuid()) into receivers from unnest(people) as t(person);
    select not exists(select 1 from generate_subscripts(people,1) as i
      where people[i]=receivers[i] or exists(select 1 from public.gift_exclusions x
        where x.event_id=eid and x.first_id=least(people[i],receivers[i]) and x.second_id=greatest(people[i],receivers[i]))) into good;
    exit when good;
  end loop;

  -- Heavy exclusions: search properly (bipartite matching), which also proves when no draw exists.
  if not good then
    giver_of := array_fill(0, array[n]); gets := array_fill(0, array[n]);
    for g in 1..n loop
      seen := array_fill(false, array[n]); found_from := array_fill(0, array[n]);
      queue := array[g]; head := 1; free_r := 0;
      while head <= array_length(queue,1) and free_r = 0 loop
        u := queue[head]; head := head + 1;
        for r in select i from generate_series(1,n) as i order by gen_random_uuid() loop
          if not seen[r] and r <> u and not exists(select 1 from public.gift_exclusions x
              where x.event_id=eid and x.first_id=least(people[u],people[r]) and x.second_id=greatest(people[u],people[r])) then
            seen[r] := true; found_from[r] := u;
            if giver_of[r] = 0 then free_r := r; exit; end if;
            queue := queue || giver_of[r];
          end if;
        end loop;
      end loop;
      if free_r = 0 then raise exception 'No draw is possible with these exclusions. Remove one and try again.'; end if;
      r := free_r;
      loop
        u := found_from[r]; prev := gets[u];
        giver_of[r] := u; gets[u] := r;
        exit when prev = 0;
        r := prev;
      end loop;
    end loop;
    receivers := people;
    for g in 1..n loop receivers[g] := people[gets[g]]; end loop;
  end if;

  insert into public.gift_assignments(event_id,giver_id,receiver_id)
    select eid, people[i], receivers[i] from generate_subscripts(people,1) as i;
  update public.gift_exchanges x set drawn_at=now() where x.event_id=eid;
  -- The audit log records that a draw happened, never who got whom.
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id,details)
    select e.family_id, auth.uid(), 'gift.drawn', 'event', eid::text, jsonb_build_object('people',n) from public.annual_events e where e.id=eid;
  insert into public.notifications(family_id,user_id,title,page)
    select e.family_id, p.person, 'Your Kris Kringle name is ready', 'kk' from public.annual_events e, unnest(people) as p(person)
    where e.id=eid and p.person <> auth.uid();
end $$;

create or replace function public.reset_gift_draw(eid uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_event_host(eid) then raise exception 'Funding Host permission required'; end if;
  perform 1 from public.gift_exchanges x where x.event_id=eid for update;
  delete from public.gift_assignments a where a.event_id=eid;
  update public.gift_exchanges x set drawn_at=null where x.event_id=eid;
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id)
    select e.family_id, auth.uid(), 'gift.reset', 'event', eid::text from public.annual_events e where e.id=eid;
end $$;

create or replace function public.set_gift_status(eid uuid, new_status text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_event_member(eid) then raise exception 'Family membership required'; end if;
  update public.gift_assignments a set status=new_status where a.event_id=eid and a.giver_id=auth.uid();
  if not found then raise exception 'You have no one to buy for yet'; end if;
end $$;

-- Totals only, so nobody learns who is buying for whom.
create or replace function public.gift_progress(eid uuid)
returns table(total integer, bought integer, delivered integer)
language sql stable security definer set search_path=public as $$
  select count(*)::integer, count(*) filter (where a.status in ('bought','delivered'))::integer,
    count(*) filter (where a.status='delivered')::integer
  from public.gift_assignments a where a.event_id=eid and public.is_event_member(eid)
$$;

-- =============== Money ===============
create or replace function public.audit_money()
returns trigger language plpgsql security definer set search_path=public as $$
declare item public.money_entries;
begin
  if tg_op='DELETE' then item := old; else item := new; end if;
  insert into public.audit_log(family_id,actor_id,action,target_type,target_id,details)
    select e.family_id, auth.uid(), 'money.' || lower(tg_op), 'money_entry', item.id::text,
      jsonb_build_object('kind',item.kind,'title',item.title,'amount_cents',item.amount_cents,'paid',item.paid)
    from public.annual_events e where e.id=item.event_id;
  return null;
end $$;
drop trigger if exists audit_money on public.money_entries;
create trigger audit_money after insert or update or delete on public.money_entries
  for each row execute function public.audit_money();

create or replace function public.budget_history(fid uuid)
returns table(event_year integer, received bigint, pledged bigint, spent bigint, owing bigint)
language sql stable security definer set search_path=public as $$
  select e.event_year,
    coalesce(sum(m.amount_cents) filter (where m.kind='contribution' and m.paid),0),
    coalesce(sum(m.amount_cents) filter (where m.kind='contribution' and not m.paid),0),
    coalesce(sum(m.amount_cents) filter (where m.kind='expense' and m.paid),0),
    coalesce(sum(m.amount_cents) filter (where m.kind='expense' and not m.paid),0)
  from public.money_entries m join public.annual_events e on e.id=m.event_id
  where e.family_id=fid and public.is_family_member(fid)
  group by e.event_year order by e.event_year desc
$$;

-- =============== Photos ===============
create or replace function public.family_photos(fid uuid)
returns table(id uuid, path text, caption text, uploaded_by uuid, event_year integer)
language sql stable security definer set search_path=public as $$
  select p.id, p.path, p.caption, p.uploaded_by, e.event_year
  from public.photos p join public.annual_events e on e.id=p.event_id
  where e.family_id=fid and public.is_family_member(fid) order by e.event_year desc, p.created_at desc
$$;

-- File paths start with the family id: <family>/<event>/<file>.jpg
create or replace function public.can_see_photo_path(object_name text)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.family_members m
  where m.user_id=auth.uid() and m.status='active' and m.family_id::text = split_part(object_name,'/',1)) $$;
create or replace function public.hosts_photo_path(object_name text)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.family_members m
  where m.user_id=auth.uid() and m.status='active' and m.role='funding_host' and m.family_id::text = split_part(object_name,'/',1)) $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('memories','memories',false,8388608,array['image/jpeg'])
on conflict(id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "memories read" on storage.objects;
drop policy if exists "memories upload" on storage.objects;
drop policy if exists "memories delete" on storage.objects;
create policy "memories read" on storage.objects for select to authenticated
  using (bucket_id='memories' and public.can_see_photo_path(name));
create policy "memories upload" on storage.objects for insert to authenticated
  with check (bucket_id='memories' and public.can_see_photo_path(name) and split_part(name,'/',3) <> '');
create policy "memories delete" on storage.objects for delete to authenticated
  using (bucket_id='memories' and public.can_see_photo_path(name)
    and (owner_id = (select auth.uid())::text or public.hosts_photo_path(name)));

-- =============== Row Level Security ===============
alter table public.platform_owners enable row level security;   -- no policies: SQL editor only
alter table public.event_roles enable row level security;
alter table public.gift_exchanges enable row level security;
alter table public.gift_participants enable row level security;
alter table public.gift_exclusions enable row level security;
alter table public.gift_assignments enable row level security;
alter table public.money_entries enable row level security;
alter table public.photos enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "roles read" on public.event_roles;
create policy "roles read" on public.event_roles for select using(public.is_event_member(event_id));

drop policy if exists "exchange read" on public.gift_exchanges;
create policy "exchange read" on public.gift_exchanges for select using(public.is_event_member(event_id));
drop policy if exists "participants read" on public.gift_participants;
create policy "participants read" on public.gift_participants for select using(public.is_event_member(event_id));
drop policy if exists "exclusions read" on public.gift_exclusions;
create policy "exclusions read" on public.gift_exclusions for select using(public.is_event_host(event_id));
drop policy if exists "own assignment read" on public.gift_assignments;
create policy "own assignment read" on public.gift_assignments for select
  using(giver_id=auth.uid() and public.is_event_member(event_id));

-- Your gift buyer can see your wishlist for that year. Nobody else can.
drop policy if exists "wishlist giver read" on public.wishlists;
create policy "wishlist giver read" on public.wishlists for select using(
  visibility <> 'private' and public.is_event_member(event_id) and exists(
    select 1 from public.gift_assignments a where a.event_id=wishlists.event_id and a.giver_id=auth.uid() and a.receiver_id=wishlists.owner_id));
drop policy if exists "wishlist items giver read" on public.wishlist_items;
create policy "wishlist items giver read" on public.wishlist_items for select using(exists(
  select 1 from public.wishlists w join public.gift_assignments a on a.event_id=w.event_id and a.receiver_id=w.owner_id
  where w.id=wishlist_items.wishlist_id and w.visibility <> 'private' and a.giver_id=auth.uid() and public.is_event_member(w.event_id)));

drop policy if exists "money read" on public.money_entries;
drop policy if exists "money insert" on public.money_entries;
drop policy if exists "money update" on public.money_entries;
drop policy if exists "money delete" on public.money_entries;
create policy "money read" on public.money_entries for select
  using(public.is_event_host(event_id) or (public.is_event_member(event_id) and (kind='expense' or member_id=auth.uid())));
create policy "money insert" on public.money_entries for insert with check(public.is_event_host(event_id) and created_by=auth.uid());
create policy "money update" on public.money_entries for update using(public.is_event_host(event_id)) with check(public.is_event_host(event_id));
create policy "money delete" on public.money_entries for delete using(public.is_event_host(event_id));

drop policy if exists "photos read" on public.photos;
drop policy if exists "photos insert" on public.photos;
drop policy if exists "photos update" on public.photos;
drop policy if exists "photos delete" on public.photos;
create policy "photos read" on public.photos for select using(public.is_event_member(event_id));
create policy "photos insert" on public.photos for insert with check(
  public.is_event_member(event_id) and uploaded_by=auth.uid()
  and path like (select e.family_id::text || '/' || e.id::text || '/%' from public.annual_events e where e.id=photos.event_id));
create policy "photos update" on public.photos for update
  using(public.is_event_member(event_id) and (uploaded_by=auth.uid() or public.is_event_host(event_id)))
  with check(public.is_event_member(event_id) and (uploaded_by=auth.uid() or public.is_event_host(event_id)));
create policy "photos delete" on public.photos for delete
  using(public.is_event_member(event_id) and (uploaded_by=auth.uid() or public.is_event_host(event_id)));

drop policy if exists "own notifications read" on public.notifications;
drop policy if exists "own notifications update" on public.notifications;
create policy "own notifications read" on public.notifications for select using(user_id=auth.uid() and public.is_family_member(family_id));
create policy "own notifications update" on public.notifications for update
  using(user_id=auth.uid() and public.is_family_member(family_id)) with check(user_id=auth.uid());

-- Organisers and assistants now manage their year's plan.
drop policy if exists "host manage annual events" on public.annual_events;
drop policy if exists "managers update events" on public.annual_events;
create policy "managers update events" on public.annual_events for update
  using(public.can_manage_event(id)) with check(public.can_manage_event(id));

drop policy if exists "schedule insert" on public.event_schedule;
drop policy if exists "schedule update" on public.event_schedule;
drop policy if exists "schedule delete" on public.event_schedule;
create policy "schedule insert" on public.event_schedule for insert with check(public.can_manage_event(event_id) and created_by=auth.uid());
create policy "schedule update" on public.event_schedule for update using(public.can_manage_event(event_id)) with check(public.can_manage_event(event_id));
create policy "schedule delete" on public.event_schedule for delete using(public.can_manage_event(event_id));

drop policy if exists "announcements read" on public.announcements;
drop policy if exists "announcements insert" on public.announcements;
drop policy if exists "announcements update" on public.announcements;
drop policy if exists "announcements delete" on public.announcements;
create policy "announcements read" on public.announcements for select
  using(public.is_event_member(event_id) and (published_at is not null or author_id=auth.uid() or public.can_manage_event(event_id)));
create policy "announcements insert" on public.announcements for insert
  with check(public.is_event_member(event_id) and author_id=auth.uid() and (published_at is null or public.can_manage_event(event_id)));
create policy "announcements update" on public.announcements for update
  using(public.can_manage_event(event_id)) with check(public.can_manage_event(event_id));
create policy "announcements delete" on public.announcements for delete
  using(public.can_manage_event(event_id) or (public.is_event_member(event_id) and author_id=auth.uid() and published_at is null));

drop policy if exists "contributions insert" on public.contributions;
drop policy if exists "contributions update" on public.contributions;
drop policy if exists "contributions delete" on public.contributions;
create policy "contributions insert" on public.contributions for insert
  with check(public.is_event_member(event_id) and created_by=auth.uid()
    and (brought_by is null or brought_by=auth.uid() or public.can_manage_event(event_id)));
create policy "contributions update" on public.contributions for update
  using(public.is_event_member(event_id) and (created_by=auth.uid() or public.can_manage_event(event_id)))
  with check(public.is_event_member(event_id) and (brought_by is null or brought_by=auth.uid() or public.can_manage_event(event_id)));
create policy "contributions delete" on public.contributions for delete
  using(public.is_event_member(event_id) and (created_by=auth.uid() or public.can_manage_event(event_id)));

-- =============== Privileges ===============
revoke all on public.platform_owners, public.event_roles, public.gift_exchanges, public.gift_participants,
  public.gift_exclusions, public.gift_assignments, public.money_entries, public.photos, public.notifications from anon, authenticated;
grant select on public.event_roles, public.gift_exchanges, public.gift_participants, public.gift_exclusions,
  public.gift_assignments, public.money_entries, public.photos, public.notifications to authenticated;
grant insert, delete on public.money_entries, public.photos to authenticated;
grant update (title, amount_cents, member_id, paid) on public.money_entries to authenticated;
grant update (caption) on public.photos to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant all on public.platform_owners, public.event_roles, public.gift_exchanges, public.gift_participants,
  public.gift_exclusions, public.gift_assignments, public.money_entries, public.photos, public.notifications to service_role;

-- Internal functions: never callable from the website.
revoke execute on function public.push_notice(uuid,text,text,uuid,boolean), public.gift_setup_check(uuid),
  public.notice_membership(), public.notice_announcement(), public.notice_event(), public.audit_money()
  from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'is_platform_owner()','is_family_admin(uuid)','can_manage_event(uuid)','family_people(uuid)',
    'set_delegated_admin(uuid,uuid,integer)','approve_member(uuid,uuid)','remove_member(uuid,uuid)',
    'create_family_invite(uuid,integer,integer)','platform_families()','platform_members(uuid)','platform_set_host(uuid,uuid)',
    'set_draw_eligible(uuid,uuid,boolean)','run_organiser_draw(uuid,integer)','set_organisers(uuid,integer,uuid,uuid,text)',
    'role_history(uuid)','claim_contribution(uuid,boolean)','save_gift_exchange(uuid,integer,numeric)',
    'set_gift_participant(uuid,uuid,boolean)','set_gift_exclusion(uuid,uuid,uuid,boolean)','run_gift_draw(uuid)',
    'reset_gift_draw(uuid)','set_gift_status(uuid,text)','gift_progress(uuid)','budget_history(uuid)','family_photos(uuid)',
    'can_see_photo_path(text)','hosts_photo_path(text)']
  loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;

commit;
