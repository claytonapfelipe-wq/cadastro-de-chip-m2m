CREATE OR REPLACE FUNCTION public.list_admin_notices()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v jsonb;
begin
  if not public.is_active_admin(auth.uid()) then
    raise exception 'Acesso restrito a administradores.' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by x.created_at desc),'[]'::jsonb) into v
  from (
    select n.id, n.title, n.scope, n.channels, n.created_at, n.push_enviados,
           coalesce(t.full_name, t.username) as destino_nome,
           (select count(*) from public.admin_notice_reads l where l.notice_id = n.id) as recebedores,
           (select count(*) from public.admin_notice_reads l where l.notice_id = n.id and l.read_at is not null) as lidos
    from public.admin_notices n
    left join public.profiles t on t.id = n.target_user
    where n.created_at > now() - interval '60 days'
    limit 40
  ) x;
  return v;
end $function$
;