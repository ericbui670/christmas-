-- Access-rule tests. LOCAL TEST DATABASE ONLY, on an empty database:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/stub.sql -f supabase/migrations/001_initial_schema.sql \
--        -f supabase/migrations/002_security_and_access_fixes.sql -f supabase/tests/access_rules_test.sql
-- Any failed check stops the run with an error.
\set QUIET 1
\pset tuples_only on

create function public.t_as(who text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub',
  case who when 'host' then '00000000-0000-0000-0000-00000000000a'
           when 'member' then '00000000-0000-0000-0000-00000000000b'
           when 'outsider' then '00000000-0000-0000-0000-00000000000c' else '' end, false);
end $$;
create function public.t_ok(label text, cond boolean) returns text language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', label; end if; return 'pass  ' || label; end $$;
-- true when the statement is refused (error) or changes no rows
create function public.t_blocked(stmt text) returns boolean language plpgsql as $$
declare n bigint;
begin execute stmt; get diagnostics n = row_count; return n = 0;
exception when others then return true; end $$;

insert into auth.users(id,email,raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','host@example.test','{"display_name":"Hana"}'),
 ('00000000-0000-0000-0000-00000000000b','member@example.test','{}'),
 ('00000000-0000-0000-0000-00000000000c','outsider@example.test','{}');
select t_ok('signup creates a profile', (select count(*)=3 from public.profiles));

set role authenticated;
select t_as('host');
select public.create_family('Test Family') as fid \gset
select public.current_event(:'fid', extract(year from now())::int) as eid \gset
select public.create_family_invite(:'fid') as code \gset

select t_as('member');
select t_ok('invitation can be accepted', public.accept_family_invite(:'code') = :'fid');
select t_ok('pending person sees own request', (select count(*)=1 from public.family_members where status='pending'));
select t_ok('pending person cannot read the family', (select count(*)=0 from public.families));
select t_ok('pending person cannot approve themself', t_blocked(format('select public.approve_member(%L,auth.uid())', :'fid')));
select t_ok('repeating the same code is harmless', public.accept_family_invite(:'code') = :'fid');

select t_as('outsider');
select t_ok('used code is refused', t_blocked(format('select public.accept_family_invite(%L)', :'code')));
select t_ok('outsider reads no family data', (select count(*)=0 from public.families) and (select count(*)=0 from public.annual_events) and (select count(*)=0 from public.family_roster(:'fid')));
select t_ok('outsider cannot create an event row', t_blocked(format('select public.current_event(%L,%s)', :'fid', extract(year from now())::int)));

select t_as('host');
select public.approve_member(:'fid','00000000-0000-0000-0000-00000000000b') \g /dev/null
select t_ok('host sees both names', (select count(*)=2 from public.family_roster(:'fid')));
select t_ok('host cannot demote themself', t_blocked('update public.family_members set role=''member'' where user_id=auth.uid()'));
select t_ok('host cannot remove themself', t_blocked(format('select public.remove_member(%L,auth.uid())', :'fid')));
select t_ok('host cannot hand-write an invitation', t_blocked(format('insert into public.family_invitations(family_id,token_hash,created_by,expires_at) values(%L,''x'',auth.uid(),''2199-01-01'')', :'fid')));
insert into public.event_schedule(event_id,title,time_of_day) values(:'eid','Lunch','12:00');

select t_as('member');
select t_ok('member reads the schedule', (select count(*)=1 from public.event_schedule));
select t_ok('member cannot add to the schedule', t_blocked(format('insert into public.event_schedule(event_id,title) values(%L,''x'')', :'eid')));
select t_ok('member cannot add in another name', t_blocked(format('insert into public.contributions(event_id,title,created_by) values(%L,''x'',''00000000-0000-0000-0000-00000000000a'')', :'eid')));
insert into public.contributions(event_id,title,brought_by) values(:'eid','Pavlova',auth.uid());
insert into public.announcements(event_id,title,body) values(:'eid','Hello','Hi all');
select t_ok('member cannot self-publish', t_blocked(format('insert into public.announcements(event_id,title,body,published_at) values(%L,''x'',''y'',now())', :'eid')));
select t_ok('member cannot approve own post', t_blocked('update public.announcements set published_at=now()'));
select t_ok('member cannot mark own phone verified', t_blocked('update public.profiles set phone_verified_at=now()'));
select t_ok('member cannot rename the family', t_blocked('update public.families set name=''Hacked'''));
select t_ok('member cannot create invites', t_blocked(format('select public.create_family_invite(%L)', :'fid')));
select t_ok('member cannot read the audit log', (select count(*)=0 from public.audit_log));
insert into public.attendance(event_id,response) values(:'eid','yes');
insert into public.wishlists(event_id,owner_id) values(:'eid',auth.uid());

select t_as('host');
select t_ok('host cannot read a private wishlist', (select count(*)=0 from public.wishlists));
select t_ok('host cannot answer for someone else', t_blocked('update public.attendance set response=''no'' where user_id=''00000000-0000-0000-0000-00000000000b'''));
update public.announcements set published_at=now();
select t_ok('actions are audited', (select count(*)>=4 from public.audit_log));
select public.remove_member(:'fid','00000000-0000-0000-0000-00000000000b') \g /dev/null

select t_as('member');
select t_ok('removed member loses access', (select count(*)=0 from public.families) and (select count(*)=0 from public.contributions));
select t_ok('removed member cannot delete old entries', t_blocked('delete from public.contributions'));

reset role;
set role anon;
select t_as('nobody');
select t_ok('signed-out visitor gets nothing', t_blocked('select * from public.families'));
select t_ok('signed-out visitor cannot call functions', t_blocked('select public.create_family(''Nope'')'));
reset role;
