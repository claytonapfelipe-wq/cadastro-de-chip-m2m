// Executar a partir da raiz em ambiente isolado com @electric-sql/pglite.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const count = async (sql) => (await db.query(sql)).rows[0].n;
const dispatch = () => count("select dispatch_dispute_reminders() n");
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema cron;
create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
create table profiles(id uuid default gen_random_uuid(),active boolean,admin boolean);
insert into profiles(active,admin) values(true,true),(true,false),(false,true);
create function is_active_admin(uuid) returns boolean language sql as $$select admin from public.profiles where id=$1$$;
create function notification_open() returns boolean language sql as $$select false$$;
create table audit_log(id serial,entity_id uuid,entity_type text default 'contestacao_fatura',after_data jsonb);
create table admin_notices(id uuid default gen_random_uuid(),title text,body text,scope text,target_user uuid,channels text[],created_by uuid,href text,cancela_em timestamptz,private_notice boolean);
create table admin_notice_reads(notice_id uuid,user_id uuid);
create table realtime_pings(kind text,target_user uuid,title text,body text,href text);
insert into audit_log(entity_id,after_data)
select gen_random_uuid(),jsonb_build_object('closed',false,'due',(now() at time zone 'America/Sao_Paulo')::date+n)
from unnest(array[-2,0,3,4,0]) as n;
insert into audit_log(entity_id,after_data) select entity_id,after_data||'{"closed":true}'::jsonb from audit_log where id=5;
`);
await db.exec(readFileSync("supabase/migrations/20261227060000_dispute_reminders.sql", "utf8"));
assert.equal(await dispatch(), 0);
await db.exec(
  "create or replace function notification_open() returns boolean language sql as $$select true$$;",
);
assert.equal(await dispatch(), 1);
assert.equal(await dispatch(), 0);
assert.equal(await count("select count(*)::int n from dispute_notice_receipts"), 3);
assert.equal(await count("select count(*)::int n from realtime_pings"), 1);
assert.equal(
  await count(
    "select count(*)::int n from admin_notices where private_notice and href='/agenda' and body like '%atraso 1%Hoje 1%dias 1%'",
  ),
  1,
);
await db.exec(
  "insert into audit_log(entity_id,after_data) select entity_id,after_data from audit_log where id=1",
);
assert.equal(await dispatch(), 0);
await db.exec(readFileSync("supabase/migrations/20261227070000_dispute_owner.sql", "utf8"));
await db.exec(`
truncate audit_log,dispute_notice_receipts,realtime_pings;
create or replace function is_active_admin(uuid) returns boolean language sql as $$select exists(select from public.profiles where id=$1 and active and admin)$$;
insert into audit_log(entity_id,after_data)
select gen_random_uuid(), jsonb_build_object('due',(now() at time zone 'America/Sao_Paulo')::date,'closed',false,'owner',jsonb_build_object('id',id)) from profiles where admin and active;
insert into profiles(active,admin) values(true,true);
`);
assert.equal(await dispatch(), 1);
assert.equal(
  await count(
    "select count(*)::int n from realtime_pings p join audit_log a on (a.after_data->'owner'->>'id')::uuid=p.target_user",
  ),
  1,
);
await db.exec(
  "update profiles set active=false where id in (select target_user from realtime_pings)",
);
assert.equal(await dispatch(), 1);
assert.equal(await dispatch(), 0);
await db.close();
console.log("Avisos de contestação validados.");
