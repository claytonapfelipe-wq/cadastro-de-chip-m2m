import {TeamPermissions} from "@/components/app/Team";
import {MessageCron} from "@/components/app/MessageCron";
import { WhatsAppSettings } from "@/components/app/WhatsAppSettings";
import { MessageCircle } from "lucide-react";
import {DeviceSecurity} from "@/components/app/DeviceSecurity";
import { ShieldCheck } from "lucide-react";
import { saveFeedback } from "@/lib/save-feedback";
import { plural } from "@/lib/utils";
import { createFileRoute, redirect, Link } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bell,
  Mail,
  Smartphone,
  ClipboardList,
  CheckCircle2,
  AlertTriangle,
  Send,
  Save,
  Coins,
  Users,
  CalendarClock,
  CalendarOff,
  ScrollText,
  Settings2,
  Palette,
  ChevronLeft,
  type LucideIcon,
} from "lucide-react";
import {
  getSettingsFn,
  saveSettingsFn,
  checkEmailFn,
  listDevicesFn,
  emailReachFn,
  sendDigestFn,
  pushSetupFn,
  testPushFn,
  smtpStatusFn,
  setSmtpPasswordFn,
  sendTestEmailFn,
  firebaseAccountStatusFn,
  setFirebaseAccountFn,
  firebaseWebConfigFn,
  saveFirebaseWebConfigFn,
  smtpConfigFn,
  saveSmtpConfigFn,
  testSmtpFn,
  smtpTestResultFn,
} from "@/lib/api/settings.functions";
import { Spinner } from "@/components/app/Loading";
import type { Settings } from "@/lib/api/settings.server";
import { PainelAvisoTeste } from "@/components/app/PainelAvisoTeste";
import { TabelaDePreco } from "@/components/app/TabelaDePreco";
import { PrecificacaoDeLinhas } from "@/components/app/Precificacao";
import { ReajusteDePrecos } from "@/components/app/ReajustePrecos";
import { CartaoAparelho } from "@/components/app/AparelhoNotificacoes";
import { RecadoParaEquipe } from "@/components/app/RecadoParaEquipe";
import { AbaPersonalizacao } from "@/components/app/Personalizacao";
import { can, type Permission } from "@/lib/user-rules";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/configuracoes/")({
  validateSearch: (s: Record<string,unknown>):{seguranca?:boolean} => s["seguranca"]===true || s["seguranca"]==="true"?{seguranca:true}:{},
  beforeLoad: ({ context }) => {
    if (!can(context.me.role, "configuracoes.gerenciar")) throw redirect({ to: "/painel" });
  },
  head: () => ({
    meta: [
      { title: "Configurações | CarBlock" },
      { name: "description", content: "Notificações, e-mail e tarefas do sistema." },
    ],
  }),
  component: Configuracoes,
});

/** Abas que moram dentro desta tela. */
const ABAS = [
  { id:"seguranca",label:"Segurança",Icon:ShieldCheck },
  { id: "notificacoes", label: "Notificações", Icon: Bell },
  { id: "email", label: "E-mail", Icon: Mail },
  { id: "whatsapp", label: "WhatsApp", Icon: MessageCircle },
  { id: "equipe", label: "Permissões de colaboradores", Icon: MessageCircle },
  { id: "mensageria", label: "Mensageria", Icon: MessageCircle },
  { id: "pwa", label: "Aplicativo (PWA)", Icon: Smartphone },
  { id: "tarefas", label: "Tarefas", Icon: ClipboardList },
  { id: "precos", label: "Preços", Icon: Coins },
  { id: "personalizacao", label: "Personalização", Icon: Palette },
] as const;

type AbaId = (typeof ABAS)[number]["id"];

/** O que cada aba resolve — é o texto que aparece no cartão. */
const DESCRICAO_ABA: Record<AbaId, string> = {
  seguranca:"Dispositivos autorizados, sessões e histórico de acessos",
  notificacoes: "Quem recebe os avisos e o resumo diário",
  email: "Servidor, remetente, senha e teste de envio",
  whatsapp: "Conexão do financeiro e teste de envio",
  equipe:"Acessos operacionais e modelos individuais",
  mensageria:"Programação e histórico de WhatsApp e e-mail",
  pwa: "Instalação no celular ou computador e notificações por push",
  tarefas: "O que o sistema cria sozinho e com que prazo",
  precos: "Tabela da empresa, custo e venda das linhas",
  personalizacao: "Nome, cores, logo e ícone do sistema",
};

/**
 * Telas que moraram para dentro de Configurações.
 *
 * O endereço de cada uma continua o mesmo (a sincronização, os avisos e os
 * atalhos do Dashboard não mudam). O que muda é só onde ela é encontrada:
 * em vez de um botão para cada coisa na lateral, um cartão aqui.
 */
const TELAS: {
  to: "/usuarios" | "/tarefas" | "/agenda" | "/auditoria" | "/feriados";
  label: string;
  descricao: string;
  Icon: LucideIcon;
  perm?: Permission;
}[] = [
  { to: "/usuarios", label: "Colaboradores", descricao: "Criar acesso, papel, CPF e pedidos de aprovação", Icon: Users, perm: "usuarios.gerenciar" },
  { to: "/tarefas", label: "Tarefas do dia", descricao: "O que a equipe precisa conferir hoje", Icon: ClipboardList },
  { to: "/agenda", label: "Minha agenda", descricao: "Seus lembretes, rotinas semanais e mensais", Icon: CalendarClock },
  { to: "/feriados", label: "Feriados", descricao: "Dias sem tarefa automática e sem resumo", Icon: CalendarOff, perm: "feriados.gerenciar" },
  { to: "/auditoria", label: "Histórico", descricao: "Quem alterou o quê, e quando", Icon: ScrollText },
];

/** Um cartão clicável da grade — mesmo desenho do painel inicial. */
function Cartao({
  titulo,
  descricao,
  Icon,
  to,
  busca,
  onClick,
}: {
  titulo: string;
  descricao: string;
  Icon: LucideIcon;
  to?: string;
  busca?: Record<string, unknown>;
  onClick?: () => void;
}) {
  const corpo = (
    <Card className="h-full border transition-shadow hover:shadow-md">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-tight">{titulo}</p>
            <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{descricao}</p>
          </div>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <Icon className="h-4 w-4" />
          </span>
        </div>
      </CardContent>
    </Card>
  );
  if (to)
    return (
      <Link to={to as never} search={(busca ?? {}) as never}>
        {corpo}
      </Link>
    );
  return (
    <button type="button" onClick={onClick} className="h-full text-left">
      {corpo}
    </button>
  );
}

export function Configuracoes() {
  // null = a grade de cartões. Ao escolher, abre aquele conteúdo aqui mesmo,
  // sem trocar de tela.
  const security = Route.useSearch().seguranca;
  const [aba, setAba] = useState<AbaId | null>(security?"seguranca":null);
  useEffect(()=>{if(security)setAba("seguranca")},[security]);
  const getSettings = useServerFn(getSettingsFn);

  const q = useQuery({
    queryKey: ["configuracoes"],
    // A grade de cartões não precisa dos dados: só carrega ao abrir uma aba.
    queryFn: () => getSettings({}),
    enabled: aba !== null && aba !== "seguranca",
  });

  const { me } = Route.useRouteContext();
  const aberta = aba ? ABAS.find((a) => a.id === aba) : null;

  /* ---------------- Grade de cartões (tela inicial de Configurações) ------ */
  if (!aba) {
    const cartoes = [
      ...TELAS.map((t) => ({ ...t, tipo: "tela" as const })),
      ...ABAS.map((a) => ({
        to: undefined as undefined,
        label: a.label,
        descricao: DESCRICAO_ABA[a.id],
        Icon: a.Icon,
        id: a.id,
        tipo: "aba" as const,
      })),
    ].filter((c) => c.tipo === "aba" || !c.perm || can(me.role, c.perm));

    return (
      <div className="space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Administração
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">Configurações</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Tudo que é do sistema em um só lugar. Escolha um cartão.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {cartoes.map((c) =>
            c.tipo === "tela" ? (
              <Cartao
                key={c.label}
                titulo={c.label}
                descricao={c.descricao}
                Icon={c.Icon}
                to={c.to}
              />
            ) : (
              <Cartao
                key={c.label}
                titulo={c.label}
                descricao={c.descricao}
                Icon={c.Icon}
                onClick={() => setAba(c.id)}
              />
            ),
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <Button variant="ghost" size="sm" className="-ml-2 mb-1" onClick={() => setAba(null)}>
          <ChevronLeft className="mr-1 h-4 w-4" /> Configurações
        </Button>
        <h1 className="text-2xl font-bold tracking-tight">{aberta?.label}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{DESCRICAO_ABA[aba]}</p>
      </div>

      <div className="flex flex-wrap gap-2 border-b pb-2">
        {ABAS.map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => setAba(id)}
            className={
              "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors " +
              (aba === id
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent")
            }
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>

      {aba==="equipe" ? <TeamPermissions/> : aba==="mensageria" ? <MessageCron/> : aba==="whatsapp" ? <WhatsAppSettings/> : aba==="seguranca" ? <DeviceSecurity/> : q.isPending ? (
        <Spinner label="Carregando configurações…" />
      ) : q.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível carregar as configurações.{" "}
          <Button size="sm" variant="outline" onClick={() => q.refetch()}>
            Tentar novamente
          </Button>
        </p>
      ) : aba === "notificacoes" ? (
        <AbaNotificacoes value={q.data.notificacoes} />
      ) : aba === "email" ? (
        <div className="space-y-4">
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-semibold">Configuração do servidor de e-mail</p>
                <p className="text-sm text-muted-foreground">
                  Servidor SMTP, remetente, senha e teste de envio.
                </p>
              </div>
              <Button asChild>
                <Link to="/configuracoes/email">Abrir configuração de e-mail</Link>
              </Button>
            </CardContent>
          </Card>
          <AbaEmail value={q.data.email} />
        </div>
      ) : aba === "precos" ? (
        <div className="space-y-4">
          <TabelaDePreco />
          <ReajusteDePrecos />
          <PrecificacaoDeLinhas />
        </div>
      ) : aba === "pwa" ? (
        <AbaPwa firebase={q.data.firebase} />
      ) : aba === "personalizacao" ? (
        <AbaPersonalizacao />
      ) : (
        <AbaTarefas value={q.data.tarefas} />
      )}
    </div>
  );
}

/** Bloco reutilizável: seção com botão salvar e retorno visível. */
function Secao({
  titulo,
  descricao,
  children,
  onSave,
  salvando,
  salvo,
  erro,
}: {
  titulo: string;
  descricao: string;
  children: React.ReactNode;
  onSave: () => void;
  salvando: boolean;
  salvo: boolean;
  erro: string | null;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{titulo}</CardTitle>
        <CardDescription>{descricao}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {children}
        {erro && (
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {erro}
          </div>
        )}
        <div className="flex items-center gap-3">
          <Button onClick={onSave} disabled={salvando}>
            <Save className="mr-1.5 h-4 w-4" /> {salvando ? "Salvando…" : "Salvar"}
          </Button>
          {salvo && (
            <span className="flex items-center gap-1 text-sm text-green-700">
              <CheckCircle2 className="h-4 w-4" /> Salvo
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function useSalvar<T extends Record<string, unknown>>(
  section: "notificacoes" | "email" | "firebase" | "tarefas",
  inicial: T,
) {
  const qc = useQueryClient();
  const save = useServerFn(saveSettingsFn);
  const [value, setValue] = useState<T>(inicial);
  const [salvo, setSalvo] = useState(false);

  useEffect(() => {
    setValue(inicial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(inicial)]);

  const m = useMutation({
    mutationFn: () => save({ data: { section, value } }),
    onMutate: () => setSalvo(false),
    onError: (e) => saveFeedback.error(e),
    onSuccess: () => {
      saveFeedback.success("Configurações salvas.");
      setSalvo(true);
      setTimeout(() => setSalvo(false), 2500);
      qc.invalidateQueries({ queryKey: ["configuracoes"] });
    },
  });

  return {
    value,
    set: (patch: Partial<T>) => setValue((v) => ({ ...v, ...patch })),
    salvar: () => m.mutate(),
    salvando: m.isPending,
    salvo,
    erro: m.error ? (m.error as Error).message : null,
  };
}

function Linha({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5" />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

function AbaNotificacoes({ value }: { value: Settings["notificacoes"] }) {
  const s = useSalvar("notificacoes", value);
  return (
    <Secao
      titulo="Avisos automáticos"
      descricao="O que o sistema avisa e por onde."
      onSave={s.salvar}
      salvando={s.salvando}
      salvo={s.salvo}
      erro={s.erro}
    >
      <Linha
        label="Notificação no celular e no computador (push)"
        hint="Usa o Firebase. Precisa das chaves da CarBlock — veja a aba Aplicativo."
        checked={s.value.push_ativo === true}
        onChange={(v) => s.set({ push_ativo: v })}
      />
      <Linha
        label="Avisar por e-mail"
        hint="Envia o resumo das tarefas do dia para cada colaborador."
        checked={s.value.email_ativo === true}
        onChange={(v) => s.set({ email_ativo: v })}
      />
      <Linha
        label="Resumo diário das tarefas"
        hint="Um e-mail por colaborador com o que ele precisa conferir hoje."
        checked={s.value.resumo_diario === true}
        onChange={(v) => s.set({ resumo_diario: v })}
      />
      <div className="max-w-xs space-y-1.5">
        <Label htmlFor="hora">Hora do resumo</Label>
        <Input
          id="hora"
          type="time"
          value={String(s.value.hora_resumo ?? "08:00")}
          onChange={(e) => s.set({ hora_resumo: e.target.value })}
        />
      </div>
      <Linha
        label="Avisar quando uma tarefa atrasar"
        hint="A tarefa vence hoje e não foi concluída."
        checked={s.value.avisar_tarefa_atrasada === true}
        onChange={(v) => s.set({ avisar_tarefa_atrasada: v })}
      />
    </Secao>
  );
}

function AbaEmail({ value }: { value: Settings["email"] }) {
  const s = useSalvar("email", value);
  const check = useServerFn(checkEmailFn);
  const reachFn = useServerFn(emailReachFn);
  const sendDigest = useServerFn(sendDigestFn);
  const enviarTeste = useServerFn(sendTestEmailFn);
  const qc = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);

  const q = useQuery({ queryKey: ["email-check"], queryFn: () => check({}) });
  const alcance = useQuery({ queryKey: ["email-reach"], queryFn: () => reachFn({}) });

  const mTeste = useMutation({
    mutationFn: () => enviarTeste({}),
    onSuccess: (r) =>
      setMsg(
        r.enviados
          ? `E-mail de teste enviado para ${r.destino}. Confira a caixa de entrada (e o spam).`
          : r.motivo ?? "O envio não saiu.",
      ),
    onError: (e: Error) => setMsg(e.message),
  });

  const mDigest = useMutation({
    mutationFn: () => sendDigest({}),
    onSuccess: (r) =>
      setMsg(
        r.enviadas
          ? `Resumo do dia enviado para ${plural(r.enviadas, "colaborador", "colaboradores")}.`
          : r.motivo ?? "Nada a enviar agora.",
      ),
    onError: (e: Error) => setMsg(e.message),
  });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Quem recebe</CardTitle>
          <CardDescription>
            Todo aviso do sistema vai para todos os colaboradores com acesso liberado.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {alcance.isPending ? (
            <Spinner label="Contando…" />
          ) : (
            <div className="grid grid-cols-1 gap-3 text-center sm:grid-cols-3">
              {[
                { n: alcance.data?.colaboradores ?? 0, l: "colaboradores ativos" },
                { n: alcance.data?.com_email ?? 0, l: "com e-mail cadastrado" },
                { n: alcance.data?.com_aparelho ?? 0, l: "com aparelho autorizado" },
              ].map(({ n, l }) => (
                <div key={l} className="rounded-lg border p-3">
                  <div className="text-2xl font-bold tabular-nums">{n}</div>
                  <div className="text-xs text-muted-foreground">{l}</div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Secao
        titulo="E-mail da CarBlock"
        descricao="Como o sistema se apresenta quando envia e-mail aos colaboradores."
        onSave={s.salvar}
        salvando={s.salvando}
        salvo={s.salvo}
        erro={s.erro}
      >
        <div className="space-y-1.5">
          <Label htmlFor="remetente">E-mail remetente</Label>
          <Input
            id="remetente"
            type="email"
            placeholder="notificacoes@carblock.com.br"
            value={String(s.value.remetente ?? "")}
            onChange={(e) => s.set({ remetente: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">
            Precisa ser um endereço que a CarBlock controla, já verificado no serviço de envio.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="nome">Nome que aparece</Label>
          <Input
            id="nome"
            value={String(s.value.nome_remetente ?? "")}
            onChange={(e) => s.set({ nome_remetente: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="assunto">Assunto do resumo</Label>
          <Input
            id="assunto"
            value={String(s.value.assunto_resumo ?? "")}
            onChange={(e) => s.set({ assunto_resumo: e.target.value })}
          />
        </div>
      </Secao>

      <CartaoSmtp />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Quem recebe</CardTitle>
          <CardDescription>
            Todo aviso vai para todos os colaboradores ativos com e-mail cadastrado.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {alcance.isPending ? (
            <Spinner label="Contando…" />
          ) : (
            <div className="grid grid-cols-1 gap-3 text-center sm:grid-cols-3">
              {[
                { n: alcance.data?.colaboradores ?? 0, l: "colaboradores ativos" },
                { n: alcance.data?.com_email ?? 0, l: "com e-mail" },
                { n: alcance.data?.com_aparelho ?? 0, l: "com aparelho" },
              ].map(({ n, l }) => (
                <div key={l} className="rounded-lg border p-3">
                  <div className="text-2xl font-bold tabular-nums">{n}</div>
                  <div className="text-xs text-muted-foreground">{l}</div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function AbaPwa({ firebase }: { firebase: Settings["firebase"] }) {
  const { me } = Route.useRouteContext();
  const s = useSalvar("firebase", firebase);
  const listDevices = useServerFn(listDevicesFn);
  const q = useQuery({ queryKey: ["dispositivos"], queryFn: () => listDevices({}) });

  return (
    <div className="space-y-4">
      <CartaoAparelho />
      {can(me.role, "usuarios.gerenciar") && (
        <>
          <RecadoParaEquipe />
          <PainelAvisoTeste />
        </>
      )}
      <CartaoFirebaseWeb />
      <CartaoContaServico />
      <CartaoTestePush />
      <Secao
        titulo="Aplicativo instalável"
        descricao="Use o botão de instalação no topo da tela. As opções dependem do aparelho e do navegador."
        onSave={s.salvar}
        salvando={s.salvando}
        salvo={s.salvo}
        erro={s.erro}
      >
        <div className="space-y-1.5">
          <Label htmlFor="projeto">Projeto do Firebase</Label>
          <Input
            id="projeto"
            placeholder="carblock-chips"
            value={String(s.value.projeto ?? "")}
            onChange={(e) => s.set({ projeto: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">
            Só o nome do projeto. As chaves do aplicativo (apiKey, senderId, chave VAPID) ficam
            guardadas no próprio sistema, no cadastro acima — elas são públicas e o navegador
            precisa delas para receber os avisos.
          </p>
        </div>
        <Linha
          label="Notificações push com Firebase"
          hint="Liga o envio pelo Firebase Cloud Messaging, do mesmo jeito que nos outros projetos."
          checked={s.value.ativo === true}
          onChange={(v) => s.set({ ativo: v })}
        />
      </Secao>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Aparelhos cadastrados</CardTitle>
          <CardDescription>
            Cada celular ou computador que autorizou receber avisos.{" "}
            {q.data ? plural(q.data.filter((d) => d.active).length, "ativo") : ""}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {q.isPending ? (
            <Spinner label="Carregando aparelhos…" />
          ) : !q.data?.length ? (
            <p className="text-sm text-muted-foreground">
              Nenhum aparelho autorizou notificações ainda. Ao abrir o sistema no celular e tocar em
              “Ativar notificações”, ele aparece aqui.
            </p>
          ) : (
            <div className="space-y-2">
              {q.data.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"
                >
                  <div>
                    <span className="font-medium">{d.user_name ?? "—"}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{d.platform}</span>
                  </div>
                  <Badge variant={d.active ? "default" : "secondary"}>
                    {d.active ? "ativo" : "inativo"}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function AbaTarefas({ value }: { value: Settings["tarefas"] }) {
  const s = useSalvar("tarefas", value);
  return (
    <Secao
      titulo="Central de tarefas"
      descricao="Como as tarefas do dia são criadas para os colaboradores."
      onSave={s.salvar}
      salvando={s.salvando}
      salvo={s.salvo}
      erro={s.erro}
    >
      <Linha
        label="Criar as tarefas do dia automaticamente"
        hint="Toda linha em cancelamento, reativação ou com ativação vencida gera uma tarefa de conferência."
        checked={s.value.gerar_automatico === true}
        onChange={(v) => s.set({ gerar_automatico: v })}
      />
      <Linha
        label="Avisar o colaborador quando uma tarefa for dele"
        hint="Notificação no painel, no aplicativo e por e-mail, conforme os canais ligados."
        checked={s.value.avisar_colaborador === true}
        onChange={(v) => s.set({ avisar_colaborador: v })}
      />
    </Secao>
  );
}


/** Ativa as notificações neste aparelho e mostra o estado real. */
/** Mostra se o disparo está pronto e permite mandar um teste. */
function CartaoTestePush() {
  const setupFn = useServerFn(pushSetupFn);
  const testFn = useServerFn(testPushFn);
  const [msg, setMsg] = useState<string | null>(null);

  const q = useQuery({ queryKey: ["push-setup"], queryFn: () => setupFn({}) });

  const m = useMutation({
    mutationFn: () => testFn({}),
    onSuccess: (r) =>
      setMsg(
        r.enviados
          ? `Teste enviado para ${r.enviados} de ${r.total} aparelhos. Confira o celular.`
          : "O Firebase não entregou o teste. Confira se o aparelho ainda está autorizado.",
      ),
    onError: (e: Error) => setMsg(e.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Envio das notificações</CardTitle>
        <CardDescription>
          Se o servidor já consegue disparar pelo Firebase.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {q.isPending ? (
          <Spinner label="Verificando…" />
        ) : q.isError ? (
          <p className="text-sm text-destructive">{(q.error as Error).message}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {q.data.envio_pronto ? (
                <Badge className="bg-green-600">Pronto para enviar</Badge>
              ) : (
                <Badge variant="secondary">
                  <AlertTriangle className="mr-1 h-3 w-3" /> Falta a conta de serviço
                </Badge>
              )}
              {q.data.projeto && (
                <span className="text-xs text-muted-foreground">
                  projeto {q.data.projeto}
                </span>
              )}
              <span className="text-xs text-muted-foreground">
                {plural(q.data.aparelhos, "aparelho autorizado", "aparelhos autorizados")}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => m.mutate()}
                disabled={m.isPending || !q.data.envio_pronto || q.data.meus_aparelhos === 0}
                title={
                  q.data.meus_aparelhos === 0
                    ? "Ative as notificações neste aparelho primeiro"
                    : "Enviar uma notificação de teste"
                }
              >
                <Send className="mr-1.5 h-4 w-4" />
                {m.isPending ? "Enviando…" : "Enviar teste para este aparelho"}
              </Button>
            </div>

            {q.data.meus_aparelhos === 0 && (
              <p className="text-xs text-muted-foreground">
                Ative as notificações no cartão acima para poder testar.
              </p>
            )}
            {msg && (
              <div role="status" className="rounded-lg border bg-accent/40 p-3 text-sm">
                {msg}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}


/**
 * Servidor de e-mail: todos os campos editáveis e o teste no mesmo lugar.
 *
 * A pessoa preenche servidor/porta/segurança/caixa/remetente/senha, salva e
 * dispara uma mensagem real para o e-mail que ela digitar — sem sair da aba.
 */
function CartaoSmtp() {
  const lerFn = useServerFn(smtpConfigFn);
  const gravarFn = useServerFn(saveSmtpConfigFn);
  const testarFn = useServerFn(testSmtpFn);
  const resultadoFn = useServerFn(smtpTestResultFn);
  const qc = useQueryClient();

  const q = useQuery({ queryKey: ["smtp-config"], queryFn: () => lerFn({}) });

  const [f, setF] = useState({
    host: "smtp.hostinger.com",
    port: 465,
    secure: true,
    user: "",
    from: "",
    from_name: "",
    active: false,
  });
  const [senha, setSenha] = useState("");
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);

  const [destino, setDestino] = useState("");
  const [resultado, setResultado] = useState<string | null>(null);
  const [testando, setTestando] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    setF({
      host: q.data.host || "smtp.hostinger.com",
      port: q.data.port || 465,
      secure: q.data.secure ?? true,
      user: q.data.user || "",
      from: q.data.from || "",
      from_name: q.data.from_name || "",
      active: q.data.active ?? false,
    });
    setDestino((d) => d || q.data.user || "");
  }, [q.data]);

  const mSalvar = useMutation({
    mutationFn: () => gravarFn({ data: { ...f, password: senha } }),
    onSuccess: (r) => {
      r.ok ? saveFeedback.success("Configuração de e-mail salva.") : saveFeedback.warning("Configuração salva com pendências. Confira os avisos.");
      setSenha("");
      qc.invalidateQueries({ queryKey: ["smtp-config"] });
      qc.invalidateQueries({ queryKey: ["email-check"] });
      setMsg(
        r.ok
          ? { tipo: "ok", texto: "Configuração salva. Pode testar abaixo." }
          : { tipo: "erro", texto: "Salvo, mas ainda falta: " + r.avisos.join(" ") },
      );
    },
    onError: (e: Error) => {
      saveFeedback.error(e);
      setMsg({ tipo: "erro", texto: e.message });
    },
  });

  async function testar() {
    setResultado(null);
    setTestando(true);
    try {
      const r = await testarFn({ data: { to: destino } });
      setResultado("Enviando…");
      // a ponte responde em alguns segundos
      for (let i = 0; i < 14; i++) {
        await new Promise((res) => setTimeout(res, 1500));
        const st = await resultadoFn({ data: { request: r.pedido } });
        if (st.estado === "aguardando") continue;
        if(st.estado==="incerto"){setResultado("Sem confirmação do servidor. Confira a caixa de entrada antes de repetir.");return;}
        if (st.estado === "enviado") {
          setResultado(
            `Enviado para ${r.destino}. Confira a caixa de entrada e o spam. ` +
              `Se não chegar em 1 minuto, veja o lixo eletrônico ou confira a caixa.`,
          );
        } else {
          setResultado(`Não saiu. O servidor respondeu: ${st.resposta ?? st.codigo}`);
        }
        return;
      }
      setResultado("O servidor demorou para responder. Confira se o e-mail chegou.");
    } catch (e) {
      setResultado((e as Error).message);
    } finally {
      setTestando(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Servidor de e-mail (SMTP)</CardTitle>
        <CardDescription>
          A caixa da CarBlock na Hostinger. A senha fica no cofre do banco.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {q.isPending ? (
          <Spinner label="Verificando…" />
        ) : q.isError ? (
          <p className="text-sm text-destructive">{(q.error as Error).message}</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="sm-host">Servidor SMTP</Label>
                <Input
                  id="sm-host"
                  value={f.host}
                  placeholder="smtp.hostinger.com"
                  onChange={(e) => setF({ ...f, host: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sm-port">Porta</Label>
                <Input
                  id="sm-port"
                  inputMode="numeric"
                  value={String(f.port)}
                  onChange={(e) =>
                    setF({ ...f, port: Number(e.target.value.replace(/\D/g, "")) || 0 })
                  }
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Segurança</Label>
                <Select
                  value={f.secure ? "ssl" : "nenhuma"}
                  onValueChange={(v) => setF({ ...f, secure: v === "ssl" })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ssl">SSL / TLS</SelectItem>
                    <SelectItem value="nenhuma">Nenhuma</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="sm-user">Caixa (usuário SMTP)</Label>
                <Input
                  id="sm-user"
                  type="email"
                  value={f.user}
                  placeholder="financeiro@carblock.com.br"
                  onChange={(e) => setF({ ...f, user: e.target.value })}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sm-from">E-mail do remetente</Label>
                <Input
                  id="sm-from"
                  type="email"
                  value={f.from}
                  placeholder="financeiro@carblock.com.br"
                  onChange={(e) => setF({ ...f, from: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sm-name">Nome do remetente</Label>
                <Input
                  id="sm-name"
                  value={f.from_name}
                  placeholder="CarBlock Rastreadores - Financeiro"
                  onChange={(e) => setF({ ...f, from_name: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="senha-smtp">Senha da caixa de e-mail</Label>
              <Input
                id="senha-smtp"
                type="password"
                autoComplete="new-password"
                placeholder={q.data.senha_guardada ? "••••••••" : "cole aqui a senha do e-mail"}
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {q.data.senha_guardada
                  ? "Credencial salva. Deixe em branco para manter a atual."
                  : "Armazenamento criptografado; não será exibida novamente."}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
              <div>
                <div className="flex items-center gap-2">
                  <Label htmlFor="sm-ativo">Ativar canal</Label>
                  {f.active ? (
                    <Badge className="bg-green-600">Ligado</Badge>
                  ) : (
                    <Badge variant="secondary">Desligado</Badge>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Desligado, o sistema não envia e-mail — nem o resumo diário.
                </p>
              </div>
              <Switch
                id="sm-ativo"
                checked={f.active}
                onCheckedChange={(v) => setF({ ...f, active: v })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {q.data.senha_guardada ? (
                  <span className="flex items-center gap-1 text-green-700">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Senha guardada
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-amber-700">
                    <AlertTriangle className="h-3.5 w-3.5" /> Sem senha
                  </span>
                )}
                <span>·</span>
                <span>Ponte: {q.data.ponte_ligada ? "ligada" : "não ligada"}</span>
              </div>
              <Button onClick={() => mSalvar.mutate()} disabled={mSalvar.isPending}>
                <Save className="mr-1.5 h-4 w-4" />
                {mSalvar.isPending ? "Salvando…" : "Guardar configuração"}
              </Button>
            </div>

            {msg && (
              <div
                role={msg.tipo === "erro" ? "alert" : "status"}
                className={
                  "rounded-lg border p-3 text-sm " +
                  (msg.tipo === "erro"
                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                    : "border-green-300 bg-green-50 text-green-800")
                }
              >
                {msg.texto}
              </div>
            )}

            {/* Teste embutido: digita o e-mail aqui e recebe a mensagem */}
            <div className="space-y-2 rounded-lg border border-dashed p-3">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <p className="text-sm font-semibold">Testar envio</p>
              </div>
              <p className="text-xs text-muted-foreground">
                Manda até 2 mensagens de texto reais de
                {" "}<strong className="text-foreground">{f.user || "financeiro@carblock.com.br"}</strong>{" "}
                para o e-mail abaixo. Salve a configuração antes.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[240px] flex-1 space-y-1.5">
                  <Label htmlFor="destino">E-mail para receber o teste</Label>
                  <Input
                    id="destino"
                    type="email"
                    value={destino}
                    placeholder="seu@email.com"
                    onChange={(e) => setDestino(e.target.value)}
                  />
                </div>
                <Button
                  variant="outline"
                  onClick={testar}
                  disabled={testando || !destino.includes("@") || !q.data.senha_guardada}
                  title={
                    q.data.senha_guardada
                      ? "Enviar mensagens de teste"
                      : "Guarde a senha antes de testar"
                  }
                >
                  <Send className="mr-1.5 h-4 w-4" />
                  {testando ? "Enviando…" : "Enviar teste"}
                </Button>
              </div>
              {!q.data.senha_guardada && (
                <p className="text-xs text-amber-700">
                  Guarde a senha acima para liberar o teste.
                </p>
              )}
              {resultado && (
                <div
                  role="status"
                  className={
                    "rounded-lg border p-3 text-sm " +
                    (resultado.startsWith("Enviado")
                      ? "border-green-300 bg-green-50 text-green-800"
                      : "bg-accent/40")
                  }
                >
                  {resultado}
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function CartaoContaServico() {
  const statusFn = useServerFn(firebaseAccountStatusFn);
  const salvarConta = useServerFn(setFirebaseAccountFn);
  const qc = useQueryClient();
  const [json, setJson] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const q = useQuery({ queryKey: ["firebase-conta"], queryFn: () => statusFn({}) });

  const m = useMutation({
    mutationFn: () => salvarConta({ data: { json } }),
    onSuccess: (r) => {
      saveFeedback.success("Conta de serviço salva.");
      setJson("");
      setMsg(`Conta de serviço guardada no cofre (projeto ${r.projeto}).`);
      qc.invalidateQueries({ queryKey: ["firebase-conta"] });
      qc.invalidateQueries({ queryKey: ["push-setup"] });
    },
    onError: (e: Error) => {
      saveFeedback.error(e);
      setMsg(e.message);
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Conta de serviço do Firebase</CardTitle>
        <CardDescription>
          É a credencial que o servidor usa para enviar as notificações. Fica cifrada no cofre e
          nunca é exibida de volta.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {q.isPending ? (
          <Spinner label="Verificando…" />
        ) : q.isError ? (
          <p className="text-sm text-destructive">{(q.error as Error).message}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {q.data.guardada ? (
                <Badge className="bg-green-600">Conta guardada</Badge>
              ) : (
                <Badge variant="secondary">Sem conta de serviço</Badge>
              )}
              {q.data.projeto && (
                <span className="text-xs text-muted-foreground">projeto {q.data.projeto}</span>
              )}
            </div>
            {q.data.conta && (
              <p className="text-xs text-muted-foreground">{q.data.conta}</p>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="conta-json">
                {q.data.guardada ? "Substituir a conta (opcional)" : "Conteúdo do arquivo JSON"}
              </Label>
              <textarea
                id="conta-json"
                value={json}
                onChange={(e) => setJson(e.target.value)}
                rows={4}
                spellCheck={false}
                placeholder='Cole aqui o conteúdo inteiro do arquivo que o Firebase baixou, começando com {"type": "service_account" ...'
                className="w-full rounded-lg border bg-background p-2 font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">
                Abra o arquivo `.json` baixado no Bloco de Notas, copie tudo (Ctrl+A, Ctrl+C) e cole
                aqui. Este conteúdo <strong>não vai para a conversa</strong> — vai direto para o
                cofre do banco.
              </p>
            </div>

            <Button onClick={() => m.mutate()} disabled={m.isPending || json.trim().length < 50}>
              {m.isPending ? "Guardando…" : "Guardar conta de serviço"}
            </Button>

            {msg && (
              <div role="status" className="rounded-lg border bg-accent/40 p-3 text-sm">
                {msg}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}


/** Chaves públicas do app web do Firebase, coláveis pela própria tela. */
function CartaoFirebaseWeb() {
  const lerFn = useServerFn(firebaseWebConfigFn);
  const gravarFn = useServerFn(saveFirebaseWebConfigFn);
  const qc = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);

  const q = useQuery({ queryKey: ["firebase-web"], queryFn: () => lerFn({}) });

  const [f, setF] = useState({
    apiKey: "",
    projectId: "",
    messagingSenderId: "",
    appId: "",
    vapidKey: "",
  });

  useEffect(() => {
    if (!q.data) return;
    setF({
      apiKey: q.data.apiKey || "",
      projectId: q.data.projectId || "",
      messagingSenderId: q.data.messagingSenderId || "",
      appId: q.data.appId || "",
      vapidKey: q.data.vapidKey || "",
    });
  }, [q.data]);

  const m = useMutation({
    mutationFn: () => gravarFn({ data: f }),
    onSuccess: (r) => {
      saveFeedback.success("Chaves do aplicativo salvas.");
      setMsg(`Chaves guardadas (projeto ${r.projeto}). Ative as notificações neste aparelho abaixo.`);
      qc.invalidateQueries({ queryKey: ["firebase-web"] });
      qc.invalidateQueries({ queryKey: ["push-setup"] });
    },
    onError: (e: Error) => {
      saveFeedback.error(e);
      setMsg(e.message);
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Chaves do aplicativo (Firebase web)</CardTitle>
        <CardDescription>
          O que o navegador precisa para receber as notificações. São chaves públicas — ficam
          visíveis no site de qualquer forma.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {q.isPending ? (
          <Spinner label="Verificando…" />
        ) : q.isError ? (
          <p className="text-sm text-destructive">{(q.error as Error).message}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {q.data.ativo && q.data.vapidKey ? (
                <Badge className="bg-green-600">Configurado</Badge>
              ) : (
                <Badge variant="secondary">
                  <AlertTriangle className="mr-1 h-3 w-3" /> Falta configurar
                </Badge>
              )}
              {q.data.projectId && (
                <span className="text-xs text-muted-foreground">projeto {q.data.projectId}</span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="fb-api">apiKey</Label>
                <Input
                  id="fb-api"
                  value={f.apiKey}
                  placeholder="AIzaSy..."
                  onChange={(e) => setF({ ...f, apiKey: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fb-proj">projectId</Label>
                <Input
                  id="fb-proj"
                  value={f.projectId}
                  placeholder="chipm2mcarblock"
                  onChange={(e) => setF({ ...f, projectId: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fb-sender">messagingSenderId</Label>
                <Input
                  id="fb-sender"
                  value={f.messagingSenderId}
                  placeholder="990244253419"
                  onChange={(e) => setF({ ...f, messagingSenderId: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="fb-appid">appId</Label>
                <Input
                  id="fb-appid"
                  value={f.appId}
                  placeholder="1:990244253419:web:..."
                  onChange={(e) => setF({ ...f, appId: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="fb-vapid">Chave VAPID</Label>
                <Input
                  id="fb-vapid"
                  value={f.vapidKey}
                  placeholder="BInIrGhy..."
                  onChange={(e) => setF({ ...f, vapidKey: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  Firebase → Configurações do projeto → Cloud Messaging → Certificados push da Web.
                  Cerca de 88 caracteres.
                </p>
              </div>
            </div>

            <Button onClick={() => m.mutate()} disabled={m.isPending}>
              {m.isPending ? "Salvando…" : "Salvar chaves do aplicativo"}
            </Button>

            {msg && (
              <div role="status" className="rounded-lg border bg-accent/40 p-3 text-sm">
                {msg}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
