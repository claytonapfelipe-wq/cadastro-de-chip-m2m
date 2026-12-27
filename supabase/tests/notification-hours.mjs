// Rodar com @electric-sql/pglite em ambiente isolado. Sem rede ou dados reais.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const u = "00000000-0000-4000-8000-000000000001";
const run = async (sql) => {
  try {
    return await db.exec(sql);
  } catch (e) {
    console.error(e.message, e.where);
    process.exit(1);
  }
};
const rows = async (sql) => (await db.query(sql)).rows;
await run(`
create role anon; create role authenticated; create role service_role;
create schema auth;create function auth.uid() returns uuid language sql as $$select '${u}'::uuid$$;
create function public.is_active_user(uuid) returns boolean language sql as $$select true$$;
create table profiles(id uuid primary key);insert into profiles values('${u}');
create table daily_tasks(id uuid primary key,claimed_by uuid,status text,personal boolean);
create function team_task_visible(daily_tasks) returns boolean language sql as $$select true$$;
create table push_devices(user_id uuid,token text,active bool);
insert into push_devices values('${u}','aparelho',true);
create table admin_notices(id uuid default gen_random_uuid(),target_user uuid,private_notice bool,href text,created_by uuid,created_at timestamptz default now(),cancela_em timestamptz default now()+interval '3 days',channels text[]);
create table admin_notice_reads(notice_id uuid,user_id uuid,read_at timestamptz);
create table realtime_pings(created_at timestamptz default now(),kind text,target_user uuid,title text,body text,href text);
create table team_hourly_clock(next_at timestamptz,singleton boolean);
insert into team_hourly_clock values(now()-interval '2 days',true);
create function team_hourly_due() returns boolean language sql as $$select exists(select from public.team_hourly_clock where next_at<=now())$$;
create table reactivation_tracking(id uuid,chip_id uuid,requested_at timestamptz,last_reminded date);
create table chips(id uuid,status text,reactivation_requested_at timestamptz);
create function reactivation_due() returns boolean language sql as $$select false$$;
create schema net;create schema cron;
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language sql as $$select 1::bigint$$;
create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;
`);
const read = (name) => readFileSync("supabase/migrations/" + name, "utf8");
for (const line of read("20261129210536_fd6aa076-efb0-4653-a701-60e72e91c3fe.sql").split("\n"))
  if (/^CREATE FUNCTION public\.(easter_date|base_national_holidays)/i.test(line)) await run(line);
await run(read("20261226120000_reminder_sync.sql"));
await run(read("20261226121000_reminder_cron.sql"));
for (const name of [
  "dispatch_personal_reminders",
  "dispatch_email_queue",
  "pending_notifications",
  "push_active_tokens",
  "alertar_tarefas_pendentes",
  "gerar_avisos_estoque",
  "gerar_aviso_sem_venda",
])
  await run(
    `create function ${name}() returns jsonb language plpgsql security definer as $$begin return '{}'::jsonb; end$$`,
  );
for (const name of ["my_admin_notices", "my_admin_notices_pendentes"])
  await run(
    `create function ${name}() returns int language sql as $$select count(*)::int from admin_notice_reads l join admin_notices n on n.id=l.notice_id where l.user_id = auth.uid()$$`,
  );
await run(
  "create function mark_all_admin_notices_read() returns void language sql as $$ update public.admin_notice_reads set read_at=now() where user_id = auth.uid() and read_at is null $$",
);
await run(read("20261227040000_notification_hours.sql"));
for (const [time, open] of [
  ["2026-12-28 08:59", false],
  ["2026-12-28 09:00", true],
  ["2026-12-28 17:59", true],
  ["2026-12-28 18:00", false],
  ["2026-12-25 10:00", false],
  ["2026-12-26 10:00", false],
  ["2026-12-27 10:00", false],
  ["2027-02-11 12:00", false],
  ["2027-03-26 12:00", false],
])
  assert.equal((await rows(`select notification_open('${time}-03') ok`))[0].ok, open, time);
// Simula o relógio apenas na base descartável, preservando o cálculo da próxima abertura.
await run(`alter function notification_open(timestamptz) rename to original_open;
create function notification_open(timestamptz default null) returns boolean language sql as $$select case when $1 is null then false else public.original_open($1) end$$;
insert into realtime_pings(target_user) select '${u}' from generate_series(1,5);
insert into admin_notices(target_user,private_notice,href,channels)
 select '${u}',false,'/painel',array['push'] from generate_series(1,4);
insert into admin_notice_reads select id,'${u}',null from admin_notices;
select queue_reminder_push();select mark_all_admin_notices_read();`);
assert.deepEqual(await rows("select * from claim_reminder_push()"), []);
assert.equal((await rows("select my_admin_notices() n"))[0].n, 0);
assert.equal((await rows("select count(*)::int n from deferred_pings"))[0].n, 1);
assert.equal((await rows("select * from reminder_ticks")).length, 0);
await run(`create or replace function notification_open(timestamptz default null) returns boolean language sql as $$select true$$;
update admin_notices set notify_after=now();
update admin_notice_reads set read_at=now() where notice_id=(select min(id::text)::uuid from admin_notices);
update admin_notices set cancela_em=now() where id=(select max(id::text)::uuid from admin_notices);
select queue_reminder_push();`);
assert.equal((await rows("select * from realtime_pings")).length, 1);
assert.equal((await rows("select * from reminder_ticks")).length, 1);
assert.deepEqual(
  (await rows("select destination from claim_reminder_push() order by 1")).map(
    (r) => r.destination,
  ),
  ["/painel", "/tarefas"],
);
assert.equal((await rows("select * from reminder_push_claims")).length, 2);
assert.deepEqual(await rows("select * from claim_reminder_push()"), []);
await run(
  `insert into realtime_pings(kind,target_user) select 'lembrete','${u}' from generate_series(1,3)`,
);
assert.equal((await rows("select * from realtime_pings where kind='lembrete'")).length, 1);
console.log(
  "OK: calendário, silêncio, reabertura, leitura, cancelamento, agrupamento e segunda reserva",
);
await db.close();
