import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const db = new PGlite();
const u = "00000000-0000-4000-8000-000000000001",
  t = "00000000-0000-4000-8000-000000000002";
await db.exec(`create role anon;create role authenticated;create role service_role;
create schema auth;create function auth.uid() returns uuid language sql as $$select '${u}'::uuid$$;
create function public.is_active_user(uuid) returns boolean language sql as $$select true$$;
create table profiles(id uuid primary key);insert into profiles values('${u}');
create table daily_tasks(id uuid primary key,claimed_by uuid,status text,personal boolean);
insert into daily_tasks values('${t}','${u}','pendente',false);
create table push_devices(user_id uuid,token text,active bool);
insert into push_devices values('${u}','ok',true),('${t}','outra',true),('${u}','inativo',false);
create table admin_notices(id uuid,target_user uuid,private_notice bool,href text,created_by uuid,created_at timestamptz,cancela_em timestamptz);
create table admin_notice_reads(notice_id uuid,user_id uuid,read_at timestamptz);`);
await db.exec(readFileSync("supabase/migrations/20261226120000_reminder_sync.sql", "utf8"));
await db.exec(`select reminder_sync('{"push":true,"task":"${t}","minutes":15,"high":true,"defaults":{"remind_time":"09:45","reminder_limit":"4","reminder_interval_minutes":"30"}}');
insert into admin_notices values('${t}','${u}',true,'/agenda','${u}',now(),now()+interval '1 day');
insert into admin_notice_reads values('${t}','${u}',null);
update team_reminder_settings set next_at=now();`);
console.log((await db.query("select reminder_sync()")).rows);
for (const n of [2, 0]) {
  const { rows } = await db.query("select * from claim_reminder_push()");
  console.log(rows);
  if (rows.length !== n || rows.some((r) => r.device_token !== "ok")) throw Error("destino");
}
await db.exec(`update daily_tasks set claimed_by=null;`);
if ((await db.query("select * from team_reminder_settings where minutes>0")).rows.length)
  throw Error("troca");
await db.close();
