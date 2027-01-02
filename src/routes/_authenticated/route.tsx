import {DecisionDialog} from "@/components/app/DecisionDialog";
import { DevicePresence } from "@/components/app/DeviceSecurity";
import { PinDialogs } from "@/components/app/PersonalPin";
import { idleExpired, watchIdle } from "@/lib/session-idle";
import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Building2,
  CalendarClock,
  ClipboardCheck,
  Ban,
  RotateCcw,
  ClipboardList,
  Cpu,
  Tag,
  FileSpreadsheet,
  LayoutDashboard,
  Menu,
  ScrollText,
  PanelLeftClose,
  PanelLeftOpen,
  Settings as SettingsIcon,
  Truck,
  Warehouse,
  Store,
  Users,
  type LucideIcon,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getMeFn } from "@/lib/api/app.functions";
import { can, type Permission } from "@/lib/user-rules";
import { mostrarNoMenu, configuracaoEmFoco } from "@/lib/nav-visibility";
import { agoraDataHora } from "@/lib/datetime";
import { Logo } from "@/components/app/Logo";
import { MenuDoUsuario } from "@/components/app/MenuDoUsuario";
import { StockAlertBell } from "@/components/app/StockAlerts";
import { BuscaGlobal } from "@/components/app/BuscaGlobal";
import { BotaoInstalar } from "@/components/app/BotaoInstalar";
import { AvisoAtivarNotificacoes } from "@/components/app/AvisoAtivarNotificacoes";
import { useAvisosEmTempoReal, liberarSom } from "@/lib/realtime";
import { useEstadoSincronizacao, ROTULO_SYNC } from "@/lib/use-sync";
import { Spinner, RouteProgress } from "@/components/app/Loading";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    // getSession() le a sessao do armazenamento local, sem ida a rede. Antes
    // era getUser(), que alem de ir ao servico de autenticacao ainda repetia
    // a validacao dentro do getMeFn — duas voltas antes de qualquer dado.
    const { data } = await supabase.auth.getSession();
    if (!data.session?.user)
      throw redirect({
        to: "/auth",
        search: { motivo: undefined },
        replace: true,
        state: { from: location.href } as never,
      });
    if (idleExpired()) {
      void supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      throw redirect({ to: "/auth", search: { motivo: "inatividade" }, replace: true });
    }
    try {
      const me = await getMeFn();
      return { me };
    } catch {
      await supabase.auth.signOut({ scope: "local" });
      throw redirect({ to: "/auth", search: { motivo: "sessao" } });
    }
  },
  // Enquanto o perfil nao chega, aparece o indicador — nao uma tela vazia.
  pendingComponent: () => <Spinner label="Carregando o sistema…" />,
  component: Shell,
});

type NavItem = {
  label: string;
  group: string;
  icon: LucideIcon;
  to?: "/painel" | "/usuarios" | "/auditoria" | "/fornecedores" | "/chips" | "/airtags" | "/estoque" | "/cancelamentos" | "/reativacao" | "/clientes" | "/conferencias" | "/feriados" | "/importacao" | "/revendedores" | "/tarefas" | "/agenda" | "/configuracoes" | "/configuracoes/email";
  perm?: Permission;
  comingSoon?: boolean;
  /** Dentro de Configurações: some do menu para o administrador, mas o
   *  colaborador continua vendo, porque ele não entra em Configurações. */
  dentroDeConfiguracoes?: boolean;
};

const NAV: NavItem[] = [
  { label: "Dashboard", group: "Operação", icon: LayoutDashboard, to: "/painel" },
  { label: "Chips M2M", group: "Cadastros", icon: Cpu, to: "/chips", perm: "chips.editar" },
  { label: "AirTags", group: "Cadastros", icon: Tag, to: "/airtags", perm: "chips.editar" },
  { label: "Estoque", group: "Operação", icon: Warehouse, to: "/estoque", perm: "chips.editar" },
  { label: "Cancelamentos", group: "Operação", icon: Ban, to: "/cancelamentos", perm: "chips.editar" },
  { label: "Reativação", group: "Operação", icon: RotateCcw, to: "/reativacao", perm: "chips.editar" },
  { label: "Fornecedores", group: "Cadastros", icon: Truck, to: "/fornecedores", perm: "fornecedores.editar" },
  { label: "Clientes", group: "Cadastros", icon: Building2, to: "/clientes", perm: "clientes.editar" },
  { label: "Revendedores", group: "Cadastros", icon: Store, to: "/revendedores" },
  { label: "Conferências", group: "Operação", icon: ClipboardCheck, to: "/conferencias", perm: "conferencias.editar" },
  { label: "Importar / Exportar", group: "Operação", icon: FileSpreadsheet, to: "/importacao", perm: "chips.editar" },
  { label: "Tarefas do dia", group: "Operação", icon: ClipboardList, to: "/tarefas", dentroDeConfiguracoes: true },
  { label: "Minha agenda", group: "Operação", icon: CalendarClock, to: "/agenda", dentroDeConfiguracoes: true },
  { label: "Feriados", group: "Administração", icon: ClipboardCheck, to: "/feriados", perm: "feriados.gerenciar", dentroDeConfiguracoes: true },
  { label: "Colaboradores", group: "Administração", icon: Users, to: "/usuarios", perm: "usuarios.gerenciar", dentroDeConfiguracoes: true },
  { label: "Histórico", group: "Operação", icon: ScrollText, to: "/auditoria" },
  { label: "Configurações", group: "Administração", icon: SettingsIcon, to: "/configuracoes", perm: "configuracoes.gerenciar" },
];

/** Tudo que fica dentro de Configurações — usado para marcar o menu como ativo
 *  quando a pessoa está numa dessas telas. */
const DENTRO_DE_CONFIGURACOES = new Set(
  NAV.filter((n) => n.dentroDeConfiguracoes && n.to).map((n) => n.to as string),
);

function NavList({ onNavigate, recolhido = false }: { onNavigate?: () => void; recolhido?: boolean }) {
  const { me } = Route.useRouteContext();
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav className="space-y-5" aria-label="Menu principal">
      {["Operação","Cadastros","Administração"].map(group => {
        // Itens que moraram para dentro de Configurações só ficam no menu de
        // quem NÃO abre Configurações (o colaborador). Para o administrador
        // eles aparecem como cartões na tela de Configurações.
        const items = NAV.filter(n => n.group === group && mostrarNoMenu(n, me.role));
        return items.length ? <section key={group} className={recolhido ? "space-y-1 border-t border-white/10 pt-2" : "space-y-1 pb-1"}>{!recolhido && <p className="sidebar-muted px-3 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.14em]">{group}</p>}{items.map((n) => {
        const Icon = n.icon;
        if (!n.to)
          return (
            <div
              key={n.label}
              aria-disabled="true"
              title="Módulo disponível em etapa futura"
              className="flex cursor-not-allowed items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/45"
            >
              <Icon className="h-4 w-4" />
              <span className="flex-1">{n.label}</span>
              <span className="rounded bg-sidebar-accent px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sidebar-foreground/60">
                Em breve
              </span>
            </div>
          );
        const active =
          n.to === "/configuracoes"
            ? configuracaoEmFoco(path, [...DENTRO_DE_CONFIGURACOES])
            : path.startsWith(n.to);
        return (
          <Link
            key={n.label}
            to={n.to}
            onClick={onNavigate}
            title={recolhido ? n.label : undefined}
            className={`flex items-center rounded-lg py-2.5 text-[13.5px] font-medium transition-colors ${
              recolhido ? "justify-center px-0" : "gap-3 px-3"
            } ${
              active
                ? "menu-ativo"
                : "text-[#B9C2D9] hover:bg-white/[0.07] hover:text-white"
            }`}
          >
            <Icon
              className={`h-[18px] w-[18px] shrink-0 ${active ? "" : "opacity-80"}`}
              strokeWidth={active ? 2.2 : 1.9}
            />
            {!recolhido && <span className="flex-1">{n.label}</span>}
            {n.comingSoon && !recolhido && <span className="text-[10px] opacity-75">Em breve</span>}
          </Link>
        );
      })}</section> : null; })}
    </nav>
  );
}

/** Abas do topo, como no modelo: as telas principais sempre à mão. */
const ABAS: { to: NavItem["to"]; label: string }[] = [
  { to: "/painel", label: "Visão geral" },
  { to: "/chips", label: "Chips" },
  { to: "/airtags", label: "AirTags" },
  { to: "/clientes", label: "Clientes" },
  { to: "/estoque", label: "Estoque" },
  { to: "/fornecedores", label: "Fornecedores" },
  { to: "/revendedores", label: "Revendedores" },
];

function Abas() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <div className="hidden border-b bg-card/95 backdrop-blur lg:block">
      <nav
        className="mx-auto flex max-w-[1500px] gap-1 overflow-x-auto px-6"
        aria-label="Telas principais"
      >
        {ABAS.map((a) => {
          const ativa = path === a.to || (a.to !== "/painel" && path.startsWith(a.to!));
          return (
            <Link
              key={a.to}
              to={a.to as never}
              className={`relative whitespace-nowrap px-3 py-3 text-[13px] font-medium transition-colors ${
                ativa
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {a.label}
              {ativa && (
                <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-primary" />
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function Shell() {
  const { me } = Route.useRouteContext();
  const navigate = useNavigate();
  const [locked, lock] = useState(false);
  useEffect(() => watchIdle(() => {
    lock(true);
    const login = () => window.location.replace("/auth?motivo=inatividade");
    // A stalled network request must not leave the dashboard visible.
    const timeout = window.setTimeout(login, 3000);
    void supabase.auth.signOut({ scope: "local" }).catch(() => undefined).finally(() => {
      window.clearTimeout(timeout);
      login();
    });
  }), []);
  if (locked) return <Spinner label="Sessão expirada…" />;
  return (
    <AvisoAtivarNotificacoes key={me.id} userId={me.id} onExit={async () => {
      await supabase.auth.signOut({ scope: "local" });
      await navigate({ to: "/auth", search: { motivo: undefined } });
    }}>
      <>
        <DecisionDialog/>
        <PinDialogs admin={me.role === "administrador"} />
        <AuthenticatedApp />
      </>
    </AvisoAtivarNotificacoes>
  );
}

function HeaderClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const { data, hora } = agoraDataHora(now);
  return (
    <span className="hidden shrink-0 flex-col items-end leading-tight text-muted-foreground sm:flex">
      <span className="text-[11px] tabular-nums">{data}</span>
      <span className="text-xs font-semibold tabular-nums">{hora}</span>
    </span>
  );
}

function AuthenticatedApp() {
  const { me } = Route.useRouteContext();
  // Avisos na hora, no sino e com som — vale também para o app instalado.
  useAvisosEmTempoReal();
  // O navegador só libera som depois de um gesto: destravamos no primeiro
  // toque/clique, uma vez por sessão, para o aviso que chegar sozinho tocar.
  useEffect(() => {
    if (sessionStorage.getItem("carblock:som-liberado")) return;
    const soltar = () => {
      liberarSom();
      sessionStorage.setItem("carblock:som-liberado", "1");
      window.removeEventListener("pointerdown", soltar);
      window.removeEventListener("keydown", soltar);
    };
    window.addEventListener("pointerdown", soltar, { once: true });
    window.addEventListener("keydown", soltar, { once: true });
    return () => {
      window.removeEventListener("pointerdown", soltar);
      window.removeEventListener("keydown", soltar);
    };
  }, []);
  // true enquanto o router esta indo buscar a proxima tela
  const carregando = useRouterState({ select: (s) => s.isLoading });
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);

  // Menu recolhido: so os icones, mais espaço para a tela. A escolha fica
  // guardada no navegador e vale nas próximas visitas.
  const [recolhido, setRecolhido] = useState(
    () => typeof localStorage !== "undefined" && localStorage.getItem("carblock-menu-recolhido") === "1",
  );
  useEffect(() => {
    document.documentElement.classList.toggle("menu-recolhido", recolhido);
    localStorage.setItem("carblock-menu-recolhido", recolhido ? "1" : "0");
  }, [recolhido]);
  const path = useRouterState({ select: s => s.location.pathname });
  useEffect(() => { const value = localStorage.getItem("carblock-theme") === "dark"; setDark(value); document.documentElement.classList.toggle("dark",value); }, []);
  function toggleTheme() { const value = !dark; setDark(value); document.documentElement.classList.toggle("dark",value); localStorage.setItem("carblock-theme",value ? "dark" : "light"); }
  const sync = useEstadoSincronizacao();
  // O título do cabeçalho acompanha a tela, inclusive as que moram dentro de
  // Configurações — o caminho continua o de antes, nada mudou de endereço.
  const title = path.startsWith("/configuracoes")
    ? "Configurações"
    : (NAV.find(n => n.to === path)?.label ?? "Cadastro de Chips M2M");
  async function logout() {
    await supabase.auth.signOut();
    navigate({ to: "/auth", search: { motivo: undefined } });
  }
  const clientsPage=path==="/chips" || path==="/chips/" || path==="/clientes" || path==="/clientes/";
  const roleLabel = me.role === "administrador" ? "Administrador" : "Colaborador";
  const email = (me as { email?: string | null }).email ?? null;
  return (
    <div className={`min-h-screen bg-background ${clientsPage?"cb-page":recolhido ? "lg:pl-20" : "lg:pl-64"}`}>
      <RouteProgress active={carregando} />
      {!clientsPage && <aside
        className={`fixed inset-y-0 left-0 hidden flex-col app-sidebar p-4 lg:flex ${
          recolhido ? "w-20 px-2" : "w-64"
        }`}
      >
        {/* Logo e, ao lado dela, o botão discreto de recolher o menu.
            Ele fica aqui em cima para não chamar atenção no rodapé. */}
        {recolhido ? (
          <div className="mb-6 flex flex-col items-center gap-2 pt-2">
            <Logo inverted compacto />
            <button
              type="button"
              onClick={() => setRecolhido(false)}
              className="btn-recolher-topo"
              title="Expandir o menu"
              aria-label="Expandir o menu"
              aria-expanded={false}
            >
              <PanelLeftOpen className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        ) : (
          <div className="mb-6 flex items-center gap-1 px-2 pt-2">
            <Logo inverted />
            <button
              type="button"
              onClick={() => setRecolhido(true)}
              className="btn-recolher-topo ml-auto shrink-0"
              title="Recolher o menu"
              aria-label="Recolher o menu"
              aria-expanded
            >
              <PanelLeftClose className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto">
          <NavList recolhido={recolhido} />
        </div>
      </aside>}
      <header className="sticky top-0 z-20 flex h-16 items-center gap-1.5 border-b bg-card/95 px-3 backdrop-blur sm:gap-3 sm:px-6">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className={clientsPage?"":"lg:hidden"} aria-label="Abrir menu">
              <Menu className="h-5 w-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 max-w-[90vw] overflow-y-auto border-0 app-sidebar p-4">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <div className="mb-8 flex items-center gap-2 px-2 pt-2">
              <Logo inverted />
              <MenuDoUsuario
                nome={me.full_name}
                email={email}
                papel={roleLabel}
                dark={dark}
                onToggleTheme={toggleTheme}
                onLogout={() => void logout()}
                variante="gaveta"
              />
            </div>
            <NavList onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
        <span className="hidden min-w-0 truncate text-sm font-semibold sm:inline sm:text-base lg:hidden">
          {title}
        </span>
        {clientsPage && <div className="hidden md:flex gap-4 items-center whitespace-nowrap"><img src="/carblock-simbolo.png" className="size-8" alt=""/><b>CarBlock Rastreadores</b><span className="opacity-80 ml-3">Operação　 › </span><strong className="text-teal-300">{path.startsWith("/chips")?"Chips M2M":"Clientes"}</strong></div>}
        {!clientsPage && <BuscaGlobal />}
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2 md:gap-3">
          <BotaoInstalar />
          <StockAlertBell key={me.id} userId={me.id} />
          <HeaderClock />
          <button
            type="button"
            onClick={sync.verificarAgora}
            title={ROTULO_SYNC[sync.estado] + " — clique para atualizar agora"}
            aria-label={ROTULO_SYNC[sync.estado]}
            className="flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs transition hover:bg-accent"
          >
            <span
              aria-hidden="true"
              className={
                "h-2.5 w-2.5 rounded-full " +
                (sync.estado === "sincronizado"
                  ? "bg-emerald-500"
                  : sync.estado === "desatualizado"
                    ? "bg-amber-500 animate-pulse"
                    : "bg-rose-500")
              }
            />
            <span className="hidden text-muted-foreground xl:inline">
              {ROTULO_SYNC[sync.estado]}
            </span>
          </button>
        </div>
        {/* O menu do usuário (perfil, tema e sair) vive no avatar, num
            componente só: aqui na barra e no topo da gaveta do celular. O menu
            lateral ficou apenas com a navegação. */}
        <MenuDoUsuario
          nome={me.full_name}
          email={email}
          papel={roleLabel}
          dark={dark}
          onToggleTheme={toggleTheme}
          onLogout={() => void logout()}
        />
      </header>
      <DevicePresence id={me.id} />
      {!clientsPage && <Abas />}
      <main className={clientsPage?"mx-auto max-w-[1740px] px-3 py-4 md:px-7 xl:px-10 xl:py-7":"mx-auto max-w-[1500px] px-4 py-6 sm:px-6 sm:py-8"}>
        <Outlet />
      </main>
    </div>
  );
}