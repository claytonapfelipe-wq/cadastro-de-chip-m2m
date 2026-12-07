-- Descarte: a vida final do chip (decisão do dono, 07/12/2026).
--
-- O chip descartado sai do estoque e das cobranças e NUNCA volta: é baixa
-- definitiva para chip queimado, estragado, extraviado, perdido ou roubado.
--
-- Além do descarte, esta migração corrige dois pontos que já existiam:
--   1. "inativo" voltava a ativar. Agora inativo é degrau intermediário:
--      só segue para descarte (ou é corrigido para cancelado pela RPC
--      revert_inactive_to_canceled, quando a operadora confirmar).
--   2. A contagem de situação não incluía inativo, reativação pedida nem
--      descartado — por isso o total não fechava com a soma das abas.

-- ---------------------------------------------------------------------------
-- 1. Situação nova e registros do descarte
-- ---------------------------------------------------------------------------
alter type public.chip_status add value if not exists 'descartado';

alter table public.chips
  add column if not exists disposal_reason text,
  add column if not exists disposed_at timestamptz,
  add column if not exists disposed_by uuid references public.profiles(id);

comment on column public.chips.disposal_reason is
  'Motivo do descarte definitivo. Obrigatorio quando status = descartado.';
comment on column public.chips.disposed_at is
  'Momento do descarte. Registrado automaticamente pela RPC discard_chip.';
comment on column public.chips.disposed_by is
  'Quem deu baixa definitiva no chip.';

create table if not exists public.disposal_reasons (
  code text primary key,
  label text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

comment on table public.disposal_reasons is
  'Motivos aceitos no descarte de chip. "outro" exige descricao livre.';

insert into public.disposal_reasons (code, label) values
  ('danificado', 'Danificado'),
  ('queimado',   'Queimado'),
  ('extraviado', 'Extraviado'),
  ('perdido',    'Perdido'),
  ('roubado',    'Roubado'),
  ('outro',      'Outro (descreva)')
on conflict (code) do nothing;

alter table public.disposal_reasons enable row level security;

drop policy if exists disposal_reasons_read on public.disposal_reasons;
create policy disposal_reasons_read on public.disposal_reasons
  for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- 2. Travas do descarte
--    Só a RPC própria aplica descarte; o registro é imutável e nada sai
--    de "descartado", nem por escrita direta.
-- ---------------------------------------------------------------------------
create or replace function public.guard_chip_disposal()
returns trigger language plpgsql as $f$
declare a text := coalesce(current_setting('app.chip_action', true), '');
begin
  if new.status = 'descartado' and (tg_op = 'INSERT' or old.status is distinct from 'descartado') then
    if a <> 'chip_descartado' then
      raise exception 'Descarte so pela acao propria de descarte.' using errcode = '22023';
    end if;
    if nullif(btrim(coalesce(new.disposal_reason, '')), '') is null then
      raise exception 'Informe o motivo do descarte.' using errcode = '22023';
    end if;
    new.disposed_at := coalesce(new.disposed_at, now());
    new.disposed_by := coalesce(new.disposed_by, auth.uid());
  end if;
  if tg_op = 'UPDATE' and old.status = 'descartado' and new.status <> 'descartado' then
    raise exception 'Chip descartado nao pode voltar: o descarte e definitivo.' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and old.status = 'descartado'
     and (new.disposal_reason is distinct from old.disposal_reason
          or new.disposed_at is distinct from old.disposed_at) then
    raise exception 'O registro do descarte e imutavel.' using errcode = '22023';
  end if;
  return new;
end $f$;

drop trigger if exists chips_guard_disposal on public.chips;
create trigger chips_guard_disposal
  before insert or update on public.chips
  for each row execute function public.guard_chip_disposal();

-- ---------------------------------------------------------------------------
-- 3. RPC de descarte: exige motivo, grava autor e data, irreversível
-- ---------------------------------------------------------------------------
create or replace function public.discard_chip(p_id uuid, p_revision integer, p_reason text, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $f$
declare u uuid := auth.uid(); r public.chips;
begin
  if u is null or not public.is_active_user(u) then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.user_roles where user_id = u and role = 'administrador') then
    raise exception 'Somente administrador pode dar baixa definitiva.' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Informe o motivo do descarte.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.disposal_reasons where code = p_reason and active) then
    raise exception 'Motivo de descarte invalido.' using errcode = '22023';
  end if;
  if p_reason = 'outro' and nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'Descreva o motivo no campo de observacao.' using errcode = '22023';
  end if;

  select * into r from public.chips where id = p_id for update;
  if not found then raise exception 'Chip nao encontrado.' using errcode = 'P0002'; end if;
  if r.revision is distinct from p_revision then
    raise exception 'Registro alterado por outro usuario. Atualize e tente novamente.' using errcode = '40001';
  end if;
  if r.status = 'descartado' then
    raise exception 'Chip ja descartado.' using errcode = '22023';
  end if;

  perform set_config('app.chip_action', 'chip_descartado', true);
  update public.chips set
    status = 'descartado',
    disposal_reason = p_reason,
    disposed_at = now(),
    disposed_by = u,
    notes = case when nullif(btrim(coalesce(p_note, '')), '') is null then notes
                 else left(concat_ws(' | ', notes, 'Descarte: ' || btrim(p_note)), 2000) end
  where id = p_id;
  return p_id;
end $f$;

revoke all on function public.discard_chip(uuid, integer, text, text) from anon;
grant execute on function public.discard_chip(uuid, integer, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Corrigir inativo -> cancelado (quando a operadora confirmar)
--    Serve para os chips que entrarem como inativos na importação da base
--    histórica, por falta da data real de cancelamento.
-- ---------------------------------------------------------------------------
create or replace function public.revert_inactive_to_canceled(p_id uuid, p_effective date)
returns uuid language plpgsql security definer set search_path = public as $f$
declare u uuid := auth.uid(); r public.chips;
begin
  if u is null or not public.is_active_user(u) then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  if p_effective is null or p_effective > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Informe a data real do cancelamento, sem data futura.' using errcode = '22023';
  end if;
  select * into r from public.chips where id = p_id for update;
  if not found then raise exception 'Chip nao encontrado.' using errcode = 'P0002'; end if;
  if r.status <> 'inativo' then
    raise exception 'So chip inativo pode voltar para cancelado.' using errcode = '22023';
  end if;

  perform set_config('app.chip_action', 'chip_cancelado_historico', true);
  update public.chips set
    status = 'cancelado',
    cancellation_sent_at = coalesce(cancellation_sent_at, p_effective::timestamptz),
    cancellation_effective_at = p_effective::timestamptz
  where id = p_id;
  return p_id;
end $f$;

revoke all on function public.revert_inactive_to_canceled(uuid, date) from anon;
grant execute on function public.revert_inactive_to_canceled(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Motivos para a tela (evita depender da tabela nos tipos gerados)
-- ---------------------------------------------------------------------------
create or replace function public.disposal_reason_options()
returns jsonb language sql stable security definer set search_path = public as $f$
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'label', label) order by label), '[]'::jsonb)
  from public.disposal_reasons
  where active;
$f$;

revoke all on function public.disposal_reason_options() from anon;
grant execute on function public.disposal_reason_options() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. validate_chip: reconhece as ações novas
--    (função reescrita no mesmo lote, com dois ramos a mais)
--      elsif a='chip_cancelado_historico' then
--        if old.status <> 'inativo' or new.status <> 'cancelado'
--          then raise exception 'Só chip inativo volta para cancelado.' ...
--      elsif a='chip_descartado' then
--        if new.status <> 'descartado'
--          then raise exception 'Ação de descarte exige a situação descartado.' ...
--
-- 7. list_chips: passa a devolver as contagens de inativo, reativacao
--    solicitada e descartado, para o total fechar com a soma das abas.
-- ---------------------------------------------------------------------------
