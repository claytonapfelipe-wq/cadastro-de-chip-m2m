-- O agendador usa service_role sem auth.uid(). Não ampliar a RPC de usuários.
create function public.retire_unregistered_push(p_tokens text[])
returns integer language plpgsql security invoker set search_path = ''
as $$
declare affected integer;
begin
  update public.push_devices
     set active = false
   where active and token = any(p_tokens);
  get diagnostics affected = row_count;
  return affected;
end;
$$;
revoke all on function public.retire_unregistered_push(text[]) from public, anon, authenticated;
grant execute on function public.retire_unregistered_push(text[]) to service_role;
