begin;
do $$
declare
  u uuid;
  item cb_msg.models;
  label text := gen_random_uuid()::text;
  enabled boolean;
begin
  select id into strict u from public.profiles where public.is_active_admin(id) limit 1;
  perform public.msg_admin(u,jsonb_build_object('op','save','kind','cliente','name',label,'body','Olá {{cliente_nome}}','subject','Teste','active',false));
  select * into strict item from cb_msg.models where name=label;
  if item.active then raise exception 'Modelo deveria iniciar inativo'; end if;
  foreach enabled in array array[true,false] loop
    perform public.msg_admin(u,to_jsonb(item)||jsonb_build_object('op','save','body','🎆 Feliz Ano Novo!','active',enabled));
    select * into strict item from cb_msg.models where name=label;
    if item.active <> enabled or item.body <> '🎆 Feliz Ano Novo!' then raise exception 'Falha ao salvar modelo'; end if;
  end loop;
  if exists(select from cb_msg.queue where model=item.id) then raise exception 'Agendamento inesperado'; end if;
end $$;
rollback;
