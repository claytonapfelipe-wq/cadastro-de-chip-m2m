"""Integração isolada: usa APENAS socket Unix /tmp/fase2b-pg/socket, nunca .env.
Pré-requisito: PostgreSQL descartável local, porta 55432, usuário nobody.
Executar: python3 supabase/tests/fase2b-local.py. Recria somente a base fase2b_test local.
"""
from pathlib import Path
import subprocess
from concurrent.futures import ThreadPoolExecutor
ROOT = Path(__file__).resolve().parents[2]
CMD = ['psql','-h','/tmp/fase2b-pg/socket','-p','55432','-U','nobody','-v','ON_ERROR_STOP=1','-X','-At']
subprocess.run(CMD+['-d','postgres','-c','DROP DATABASE IF EXISTS fase2b_test'],check=True,capture_output=True)
subprocess.run(CMD+['-d','postgres','-c',"CREATE DATABASE fase2b_test TEMPLATE template0 ENCODING 'UTF8'"],check=True,capture_output=True)
checks=0
def sql(query, fail=None):
    global checks
    r=subprocess.run(CMD+['-d','fase2b_test','-c',query],capture_output=True,text=True)
    if fail:
        assert r.returncode and fail in r.stderr, (query,r.stdout,r.stderr)
        checks+=1
    else:
        assert r.returncode==0, (query,r.stderr)
    return r.stdout.strip()
def equal(query,value):
    global checks
    assert sql(query)==str(value),query
    checks+=1
owner='11111111-1111-4111-8111-111111111111'
admin='22222222-2222-4222-8222-222222222222'
inactive='33333333-3333-4333-8333-333333333333'
sql('''DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA public,auth TO authenticated,anon;
CREATE TABLE public.profiles(id uuid PRIMARY KEY,full_name text,username text,active boolean,admin boolean);
CREATE FUNCTION public.is_active_user(uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT coalesce((SELECT active FROM public.profiles WHERE id=$1),false) $$;
CREATE FUNCTION public.is_active_admin(uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT coalesce((SELECT active AND admin FROM public.profiles WHERE id=$1),false) $$;
CREATE TYPE public.task_status AS ENUM('pendente','concluida','cancelada');
CREATE TYPE public.task_kind AS ENUM('manual');
CREATE TABLE public.daily_tasks(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),title text,detail text,kind task_kind,status task_status DEFAULT 'pendente',due_date date,
 assigned_to uuid,claimed_by uuid,claimed_at timestamptz,created_by uuid,personal boolean DEFAULT false,
 repeat_kind text,repeat_weekday int,repeat_day int,routine_key text,source_key text UNIQUE,
 remind_time time,next_reminder_at timestamptz,reminder_interval_minutes int DEFAULT 60,reminder_limit int DEFAULT 3,
 reminders_sent int DEFAULT 0,reminder_last_sent_at timestamptz,created_at timestamptz DEFAULT now(),
 archived_at timestamptz,archived_by uuid,done_at timestamptz,done_by uuid,done_note text,chip_id uuid);
GRANT SELECT,INSERT,UPDATE,DELETE ON daily_tasks TO authenticated;
ALTER TABLE daily_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY legacy_all ON daily_tasks FOR ALL TO authenticated USING(public.is_active_admin(auth.uid())) WITH CHECK(public.is_active_admin(auth.uid()));
CREATE POLICY own_read ON daily_tasks FOR SELECT TO authenticated USING(public.is_active_user(auth.uid()) AND (NOT personal OR created_by=auth.uid()));
CREATE POLICY personal_private ON daily_tasks AS RESTRICTIVE FOR SELECT TO authenticated USING(NOT personal OR created_by=auth.uid());
CREATE TABLE audit_log(actor_id uuid,action text,entity_type text,entity_id uuid,before_data jsonb,after_data jsonb);
CREATE FUNCTION audit_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Histórico imutável'; END $$;
''')
sql(f"INSERT INTO profiles VALUES('{owner}','Dono QA','dono',true,false),('{admin}','Admin QA','admin',true,true),('{inactive}','Inativo QA','inativo',false,false)")
base=(ROOT/'supabase/migrations/20261225204500_fase2a_lembretes_pessoais.sql').read_text()
for name in ['create_personal_task','delete_personal_task','set_task_status']:
    start=base.index('CREATE OR REPLACE FUNCTION public.'+name+'(')
    end=base.index('$function$;',start)+len('$function$;')
    sql(base[start:end])
sql((ROOT/'docs/sql/20261225223000_fase2b_agenda_privada.sql').read_text())
sql('CREATE TRIGGER audit_tasks AFTER INSERT OR UPDATE ON daily_tasks FOR EACH ROW EXECUTE FUNCTION log_task_audit()')
def as_user(query,uid=owner):
    return f"SET ROLE authenticated; SET request.jwt.claim.sub='{uid}'; {query}"
id=sql(as_user("SELECT create_personal_task('{\"title\":\"Lembrete original\",\"due_date\":\"2027-01-04\"}')" )).splitlines()[-1]
equal('SELECT count(*) FROM personal_task_history',1)
equal('SELECT count(*) FROM audit_log',0)
sql(f"UPDATE daily_tasks SET reminders_sent=2,reminder_last_sent_at=now(),next_reminder_at='2027-01-04 13:00Z' WHERE id='{id}'")
def edit(payload,uid=owner,fail=None):
    import json
    q=f"SELECT update_personal_task('{id}','{json.dumps(payload)}'::jsonb)"
    return sql(as_user(q,uid),fail)
edit({'title':'Texto editado','expected_revision':1,'reason':'Corrigir descrição'})
equal(f"SELECT reminders_sent FROM daily_tasks WHERE id='{id}'",2)
equal(f"SELECT next_reminder_at='2027-01-04 13:00Z'::timestamptz FROM daily_tasks WHERE id='{id}'",'t')
equal(f"SELECT personal_revision FROM daily_tasks WHERE id='{id}'",2)
edit({'due_date':'2027-01-05','remind_time':'14:30','expected_revision':2,'reason':'Alterar compromisso'})
equal(f"SELECT reminders_sent FROM daily_tasks WHERE id='{id}'",0)
equal(f"SELECT next_reminder_at='2027-01-05 17:30Z'::timestamptz AND reminder_last_sent_at IS NULL FROM daily_tasks WHERE id='{id}'",'t')
edit({'title':'Tentativa obsoleta','expected_revision':2,'reason':'Teste'},fail='Este lembrete mudou')
edit({'title':'Sem motivo','expected_revision':3,'reason':' '},fail='Informe a justificativa')
edit({'title':'Tentativa admin','expected_revision':3,'reason':'Teste'},uid=admin,fail='não pertence a você')
edit({'title':'Tentativa inativa','expected_revision':3,'reason':'Teste'},uid=inactive,fail='Acesso negado')
edit({'title':'Tentativa anônima','expected_revision':3,'reason':'Teste'},uid='',fail='Acesso negado')
edit({'title':'ab','expected_revision':3,'reason':'Teste'},fail='inválidos')
edit({'due_date':None,'expected_revision':3,'reason':'Teste'},fail='inválidos')
edit({'remind_time':'25:99','expected_revision':3,'reason':'Teste'},fail='out of range')
edit({'reminder_limit':21,'expected_revision':3,'reason':'Teste'},fail='inválidos')
edit({'reminder_interval_minutes':14,'expected_revision':3,'reason':'Teste'},fail='inválidos')
edit({'repeat':'mensal','month_day':29,'expected_revision':3,'reason':'Teste'},fail='dia do mês')
edit({'repeat':'semanal','weekday':7,'expected_revision':3,'reason':'Teste'},fail='dia da semana')
edit({'created_by':admin,'expected_revision':3,'reason':'Teste'},fail='Campos de edição inválidos')
sql(as_user(f"UPDATE daily_tasks SET title='Bypass' WHERE id='{id}'",admin),fail='Use as operações')
sql(as_user(f"SELECT set_config('app.personal_task_reason','forjado',true); SELECT set_config('app.personal_task_edit_id','{id}',true); UPDATE daily_tasks SET title='Bypass' WHERE id='{id}'",admin),fail='Use as operações')
sql(as_user(f"SELECT personal_task_history_list('{id}')",admin),fail='não pertence a você')
equal(as_user('SELECT count(*) FROM personal_task_history',admin).split(';')[-1] if False else as_user('SELECT count(*) FROM personal_task_history'), 'SET\nSET\n3')
equal(as_user('SELECT count(*) FROM personal_task_history',admin),'SET\nSET\n0')
sql(as_user('UPDATE personal_task_history SET reason=\'fraude\''),fail='permission denied')
sql('UPDATE personal_task_history SET reason=\'fraude\'',fail='Histórico imutável')
sql('DELETE FROM personal_task_history',fail='Histórico imutável')
sql('TRUNCATE personal_task_history',fail='Histórico imutável')
# Duas sessões disputam a mesma versão. Exatamente uma pode salvar.
import json
payload=json.dumps({'title':'Concorrência','expected_revision':3,'reason':'Concorrência QA'})
query=as_user(f"SELECT update_personal_task('{id}','{payload}')")
with ThreadPoolExecutor(max_workers=2) as pool:
    results=list(pool.map(lambda _: subprocess.run(CMD+['-d','fase2b_test','-c',query],capture_output=True,text=True),range(2)))
assert sum(r.returncode==0 for r in results)==1
assert any('Este lembrete mudou' in r.stderr for r in results)
checks+=1
sql(as_user(f"SELECT delete_personal_task('{id}')"))
equal(as_user('SELECT jsonb_array_length(my_personal_tasks(true))'),'SET\nSET\n1')
equal(as_user(f"SELECT jsonb_array_length(personal_task_history_list('{id}'))"),'SET\nSET\n5')
edit({'title':'Cancelado não edita','expected_revision':5,'reason':'Teste'},fail='pendente')
id2=sql(as_user("SELECT create_personal_task('{\"title\":\"Concluir lembrete\"}')")).splitlines()[-1]
sql(as_user(f"SELECT set_task_status('{id2}','concluida')"))
sql(as_user(f"SELECT update_personal_task('{id2}','{{\"title\":\"Mudar concluído\",\"expected_revision\":2,\"reason\":\"Teste\"}}')"),fail='pendente')
equal('SELECT count(*) FROM audit_log',0)
equal("SELECT count(*) FROM personal_task_history WHERE action='reagendado' AND reason='Alterar compromisso' AND before_data->>'title'='Texto editado' AND after_data->>'due_date'='2027-01-05'",1)
print(f'FASE2B_LOCAL_OK: {checks} verificações reais de SQL/RLS/concorrência no PostgreSQL local; zero acesso externo.')
