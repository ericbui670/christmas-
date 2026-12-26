-- Tests for migration 003. LOCAL TEST DATABASE ONLY, on its own empty database:
--   psql -v ON_ERROR_STOP=1 -f stub.sql -f ../migrations/001_initial_schema.sql \
--        -f ../migrations/002_security_and_access_fixes.sql -f ../migrations/003_family_features.sql -f features_test.sql
-- Any failed check stops the run with an error.
\set QUIET 1
\pset tuples_only on

create function public.uid_of(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid $$;
create function public.t_as(n int) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', case when n=0 then '' else public.uid_of(n)::text end, false); end $$;
create function public.t_ok(label text, cond boolean) returns text language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', label; end if; return 'pass  ' || label; end $$;
create function public.t_blocked(stmt text) returns boolean language plpgsql as $$
declare n bigint;
begin execute stmt; get diagnostics n = row_count; return n = 0;
exception when others then return true; end $$;

-- 1 = Host, 2-4 = relatives, 9 = outsider
insert into auth.users(id,email,raw_user_meta_data)
  select uid_of(n), n || '@example.test', jsonb_build_object('display_name','P' || n) from unnest(array[1,2,3,4,9]) n;
set role authenticated;
select t_as(1);
select public.create_family('Test Family') as fid \gset
select extract(year from now())::int as yr \gset
select public.current_event(:'fid', :yr) as eid \gset
select public.create_family_invite(:'fid', 7, 3) as code \gset
select t_as(2); select public.accept_family_invite(:'code') \g /dev/null
select t_as(3); select public.accept_family_invite(:'code') \g /dev/null
select t_as(4); select public.accept_family_invite(:'code') \g /dev/null

-- ----- Delegated administrator -----
select t_as(1); select public.approve_member(:'fid', uid_of(2)) \g /dev/null
select t_ok('member cannot grant themself admin', (select t_as(2)) is not null and t_blocked(format('select public.set_delegated_admin(%L,%L,7)', :'fid', uid_of(2))));
select t_ok('member cannot approve people', t_blocked(format('select public.approve_member(%L,%L)', :'fid', uid_of(3))));
select t_as(1); select public.set_delegated_admin(:'fid', uid_of(2), 7) \g /dev/null
select t_as(2);
select public.approve_member(:'fid', uid_of(3)) \g /dev/null
select t_ok('delegated admin can approve', (select count(*)=1 from public.family_people(:'fid') where user_id=uid_of(3) and status='active'));
select t_ok('delegated admin cannot remove an active member', t_blocked(format('select public.remove_member(%L,%L)', :'fid', uid_of(3))));
select t_ok('delegated admin cannot run the draw', t_blocked(format('select public.run_organiser_draw(%L,%s)', :'fid', :yr)));
select t_ok('delegated admin cannot add money', t_blocked(format('insert into public.money_entries(event_id,kind,title,amount_cents) values(%L,''expense'',''x'',5)', :'eid')));
reset role; update public.family_members set admin_until = now() - interval '1 minute' where user_id=uid_of(2); set role authenticated;
select t_ok('expired admin loses access', t_blocked(format('select public.approve_member(%L,%L)', :'fid', uid_of(4))));
select t_as(1);
select t_ok('expired admin shows as a member', (select role='member' from public.family_people(:'fid') where user_id=uid_of(2)));
select public.approve_member(:'fid', uid_of(4)) \g /dev/null

-- ----- Platform Owner -----
select t_as(2);
select t_ok('nobody can make themself Platform Owner', t_blocked(format('insert into public.platform_owners(user_id) values(%L)', uid_of(2))));
select t_ok('ordinary user cannot list families', (select count(*)=0 from public.platform_families()));
select t_ok('ordinary user cannot change the Host', t_blocked(format('select public.platform_set_host(%L,%L)', :'fid', uid_of(2))));
reset role; insert into public.platform_owners(user_id) values(uid_of(9)); set role authenticated;
select t_as(9);
select t_ok('Platform Owner sees families', (select count(*)=1 from public.platform_families()));
select t_ok('Platform Owner cannot read family content', (select count(*)=0 from public.families) and (select count(*)=0 from public.event_roles));
select public.platform_set_host(:'fid', uid_of(2)) \g /dev/null
reset role;
select t_ok('still exactly one Host after change', (select count(*)=1 and bool_and(user_id=uid_of(2)) from public.family_members where role='funding_host'));
select t_ok('Host change is recorded', (select count(*)=1 from public.audit_log where action='platform.host_changed'));
set role authenticated; select public.platform_set_host(:'fid', uid_of(1)) \g /dev/null

-- ----- Organiser draw -----
select t_as(2);
select t_ok('only the Host can draw', t_blocked(format('select public.run_organiser_draw(%L,%s)', :'fid', :yr)));
select t_ok('members cannot write roles directly', t_blocked(format('insert into public.event_roles values(%L,%L,%L)', :'eid', uid_of(2), uid_of(3))));
select t_as(1);
select public.set_draw_eligible(:'fid', uid_of(4), false) \g /dev/null
select public.run_organiser_draw(:'fid', :yr) \g /dev/null
select organiser_id as o1, assistant_id as a1 from public.role_history(:'fid') where event_year=:yr \gset
select t_ok('two different eligible people', :'o1' <> :'a1' and uid_of(4) not in (:'o1'::uuid, :'a1'::uuid));
select t_ok('a second draw for the same year is refused', t_blocked(format('select public.run_organiser_draw(%L,%s)', :'fid', :yr)));
select public.run_organiser_draw(:'fid', :yr + 1) \g /dev/null
select organiser_id as o2, assistant_id as a2 from public.role_history(:'fid') where event_year=:yr+1 \gset
select t_ok('assistant becomes organiser', :'o2' = :'a1');
select t_ok('previous organiser is not organiser or assistant again', :'o2' <> :'o1' and :'a2' <> :'o1' and :'a2' <> :'o2');
select t_ok('cannot draw a year behind a later one', t_blocked(format('select public.run_organiser_draw(%L,%s)', :'fid', :yr - 1)));
select t_ok('override needs a reason', t_blocked(format('select public.set_organisers(%L,%s,%L,%L,%L)', :'fid', :yr, uid_of(4), uid_of(1), '')));
select public.set_organisers(:'fid', :yr, uid_of(4), uid_of(1), 'Swapped by agreement') \g /dev/null
select t_ok('Host can override an exclusion', (select organiser_id=uid_of(4) and overridden from public.role_history(:'fid') where event_year=:yr));
select t_ok('draws and overrides are recorded', (select count(*)=2 from public.audit_log where action='roles.drawn') and (select count(*)=1 from public.audit_log where action='roles.overridden'));
reset role;
-- repeat the rotation many times to check the rules always hold
do $$
declare f uuid := (select id from public.families limit 1); y int := extract(year from now())::int; i int; r1 record; r2 record;
begin
  update public.family_members set draw_eligible=true;
  perform set_config('request.jwt.claim.sub', public.uid_of(1)::text, false);
  for i in 1..100 loop
    delete from public.event_roles;
    perform public.run_organiser_draw(f, y-1); perform public.run_organiser_draw(f, y); perform public.run_organiser_draw(f, y+1);
    for r1 in select r.*, e.event_year from public.event_roles r join public.annual_events e on e.id=r.event_id loop
      select r.* into r2 from public.event_roles r join public.annual_events e on e.id=r.event_id where e.event_year=r1.event_year+1;
      if found and (r2.organiser_id<>r1.assistant_id or r2.organiser_id=r1.organiser_id or r2.assistant_id=r1.organiser_id) then
        raise exception 'FAIL: rotation rule broken';
      end if;
    end loop;
  end loop;
end $$;
select t_ok('rotation rules hold over 100 three-year runs', true);
delete from public.event_roles;
set role authenticated; select t_as(1);
select public.set_draw_eligible(:'fid', uid_of(n), false) from generate_series(2,4) n \g /dev/null
select t_ok('one eligible person is not enough', t_blocked(format('select public.run_organiser_draw(%L,%s)', :'fid', :yr)));

-- ----- Organiser permissions -----
select public.set_organisers(:'fid', :yr, uid_of(2), uid_of(3), 'Test organisers') \g /dev/null
select t_as(2);
insert into public.event_schedule(event_id,title) values(:'eid','Games');
update public.annual_events set location='Park' where id=:'eid';
select t_ok('organiser manages the schedule and place', (select location='Park' from public.annual_events where id=:'eid') and (select count(*)=1 from public.event_schedule));
select t_ok('organiser cannot rename the family', t_blocked('update public.families set name=''Mine'''));
select t_as(4);
select t_ok('ordinary member cannot change the place', t_blocked('update public.annual_events set location=''x'''));
select t_ok('ordinary member cannot add to schedule', t_blocked(format('insert into public.event_schedule(event_id,title) values(%L,''x'')', :'eid')));

-- ----- Claiming food -----
insert into public.contributions(event_id,title) values(:'eid','Ice') returning id as item \gset
select public.claim_contribution(:'item', true) \g /dev/null
select t_as(3);
select t_ok('a claimed item cannot be taken', t_blocked(format('select public.claim_contribution(%L,true)', :'item')));
select t_ok('cannot unclaim for someone else', t_blocked(format('select public.claim_contribution(%L,false)', :'item')));

reset role; update public.family_members set status='left' where user_id=uid_of(4); set role authenticated;
select t_as(3); select public.claim_contribution(:'item', true) \g /dev/null
select t_ok('an item left by a former member can be claimed', (select brought_by=uid_of(3) from public.contributions where id=:'item'));
reset role; update public.family_members set status='active' where user_id=uid_of(4); set role authenticated;

-- ----- Kris Kringle -----
select t_as(2);
select t_ok('member cannot start the exchange', t_blocked(format('select public.save_gift_exchange(%L,%s,50)', :'fid', :yr)));
select t_as(1);
select public.save_gift_exchange(:'fid', :yr, 50) \g /dev/null
select t_ok('everyone is added by default', (select count(*)=4 from public.gift_participants));
select public.set_gift_exclusion(:'eid', uid_of(1), uid_of(2), true) \g /dev/null
select public.set_gift_exclusion(:'eid', uid_of(3), uid_of(4), true) \g /dev/null
select public.run_gift_draw(:'eid') \g /dev/null
select t_ok('Host sees only their own name', (select count(*)=1 and bool_and(giver_id=uid_of(1)) from public.gift_assignments));
select t_ok('second draw is refused', t_blocked(format('select public.run_gift_draw(%L)', :'eid')));
select t_ok('no changes after the draw', t_blocked(format('select public.set_gift_participant(%L,%L,false)', :'eid', uid_of(4))));
select t_ok('nobody can edit assignments', t_blocked('update public.gift_assignments set receiver_id=giver_id'));
reset role;
select t_ok('everyone gives once and receives once', (select count(*)=4 and count(distinct receiver_id)=4 and count(distinct giver_id)=4 from public.gift_assignments));
select t_ok('no self or excluded pairs', not exists(select 1 from public.gift_assignments a where giver_id=receiver_id
  or exists(select 1 from public.gift_exclusions x where x.first_id=least(a.giver_id,a.receiver_id) and x.second_id=greatest(a.giver_id,a.receiver_id))));
select receiver_id as r2 from public.gift_assignments where giver_id=uid_of(2) \gset
set role authenticated;
select set_config('request.jwt.claim.sub', :'r2', false) \g /dev/null
insert into public.wishlists(event_id,owner_id) values(:'eid', auth.uid()) returning id as wl \gset
insert into public.wishlist_items(wishlist_id,title,alternative) values(:'wl','Socks','A book');
select t_as(2);
select t_ok('gift buyer can read the wishlist', (select count(*)=1 from public.wishlist_items));
select t_ok('gift buyer cannot change the wishlist', t_blocked('update public.wishlist_items set title=''x''') and t_blocked('delete from public.wishlist_items'));
select t_as(n) from generate_series(1,4) n where uid_of(n) not in (uid_of(2), :'r2'::uuid) limit 1 \g /dev/null
select t_ok('others cannot read that wishlist', (select count(*)=0 from public.wishlist_items));
select t_as(2);
select public.set_gift_status(:'eid','bought') \g /dev/null
select t_ok('progress shows totals only', (select total=4 and bought=1 and delivered=0 from public.gift_progress(:'eid')));
select t_as(1);
select public.reset_gift_draw(:'eid') \g /dev/null
select t_ok('reset clears names', (select count(*)=0 from public.gift_assignments));
-- impossible: person 1 can give to nobody
select public.set_gift_exclusion(:'eid', uid_of(1), uid_of(n), true) from generate_series(2,4) n \g /dev/null
select t_ok('impossible draw is refused', t_blocked(format('select public.run_gift_draw(%L)', :'eid')));
reset role;
select t_ok('refused draw saves nothing', (select count(*)=0 from public.gift_assignments) and (select drawn_at is null from public.gift_exchanges));
select t_ok('audit log never names who got whom', not exists(select 1 from public.audit_log where action like 'gift.%' and details ?| array['receiver','giver']));

-- heavy exclusions: ten people who may only draw a neighbour, so the fallback search must run
insert into auth.users(id,email) select uid_of(n), n || '@example.test' from generate_series(11,16) n;
insert into public.family_members(family_id,user_id) select :'fid', uid_of(n) from generate_series(11,16) n;
delete from public.gift_exclusions;
insert into public.gift_participants(event_id,user_id) select :'eid', uid_of(n) from generate_series(11,16) n;
create temp table ring as select n, row_number() over (order by n) as pos from unnest(array[1,2,3,4,11,12,13,14,15,16]) n;
insert into public.gift_exclusions
  select :'eid', least(uid_of(a.n),uid_of(b.n)), greatest(uid_of(a.n),uid_of(b.n)) from ring a join ring b on a.pos<b.pos
  where b.pos - a.pos not in (1,9);
grant select on ring to authenticated;
set role authenticated; select t_as(1);
select public.run_gift_draw(:'eid') \g /dev/null
reset role;
select t_ok('tight exclusions still give a valid draw', (select count(*)=10 and count(distinct receiver_id)=10 from public.gift_assignments)
  and not exists(select 1 from public.gift_assignments a join public.gift_exclusions x
    on x.first_id=least(a.giver_id,a.receiver_id) and x.second_id=greatest(a.giver_id,a.receiver_id)));

-- ----- Money -----
set role authenticated; select t_as(1);
insert into public.money_entries(event_id,kind,title,amount_cents,member_id,paid) values
  (:'eid','contribution','Share',5000,uid_of(2),true), (:'eid','contribution','Share',7000,uid_of(3),false), (:'eid','expense','Ham',9000,null,true);
select t_as(2);
select t_ok('member sees own share and expenses only', (select count(*)=2 from public.money_entries));
select t_ok('member sees year totals', (select received=5000 and pledged=7000 and spent=9000 and owing=0 from public.budget_history(:'fid')));
select t_ok('member cannot change money', t_blocked('update public.money_entries set paid=true') and t_blocked('delete from public.money_entries'));
select t_as(1); update public.money_entries set paid=true where amount_cents=7000; delete from public.money_entries where kind='expense';
reset role;
select t_ok('money changes are recorded', (select count(*)=5 from public.audit_log where action like 'money.%'));
set role authenticated;

-- ----- Photos -----
select t_as(2);
select :'fid' || '/' || :'eid' || '/a.jpg' as path \gset
insert into storage.objects(bucket_id,name) values('memories', :'path');
insert into public.photos(event_id,path,caption) values(:'eid', :'path', 'Lunch');
select t_ok('member can add a photo', (select count(*)=1 from public.family_photos(:'fid')) and (select count(*)=1 from storage.objects));
select t_ok('photo cannot point outside the family folder', t_blocked(format('insert into public.photos(event_id,path) values(%L,''other/x/y.jpg'')', :'eid')));
select t_as(9);
select t_ok('outsider sees no photos or files', (select count(*)=0 from public.photos) and (select count(*)=0 from storage.objects) and (select count(*)=0 from public.family_photos(:'fid')));
select t_ok('outsider cannot upload into the family folder', t_blocked(format('insert into storage.objects(bucket_id,name) values(''memories'',%L)', :'fid' || '/x/b.jpg')));
select t_as(3);
select t_ok('another member cannot delete or recaption it', t_blocked('delete from public.photos') and t_blocked('delete from storage.objects') and t_blocked('update public.photos set caption=''x'''));
select t_as(1);
delete from storage.objects; delete from public.photos;
select t_ok('Host can delete any photo', (select count(*)=0 from public.photos) and (select count(*)=0 from storage.objects));

-- ----- Notifications and signed-out visitors -----
select t_as(3);
insert into public.announcements(event_id,title,body) values(:'eid','Parking','Use the back');
select t_ok('notification functions are internal', t_blocked(format('select public.push_notice(%L,''spam'',''home'')', :'fid')));
select t_ok('members cannot write notifications', t_blocked(format('insert into public.notifications(family_id,user_id,title) values(%L,%L,''x'')', :'fid', uid_of(1))));
select t_as(1);
select t_ok('Host is told an update is waiting', exists(select 1 from public.notifications where title like '%waiting for approval%'));
select t_ok('people only see their own notifications', (select bool_and(user_id=uid_of(1)) from public.notifications));
reset role; set role anon; select t_as(0);
select t_ok('signed-out visitor gets nothing new', t_blocked('select * from public.money_entries') and t_blocked('select * from public.photos')
  and t_blocked('select * from public.event_roles') and t_blocked('select public.platform_families()') and t_blocked('select * from storage.objects where bucket_id=''memories'''));
reset role;
