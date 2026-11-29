import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useState } from "react";
import {
  Building2,
  ClipboardCheck,
  Cpu,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getMeFn } from "@/lib/api/app.functions";
import { can, type Permission } from "@/lib/user-rules";
import { Logo } from "@/components/app/Logo";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data } = await supabase.auth.getUser();
    if (!data.user)
      throw redirect({
        to: "/auth",
        search: { motivo: undefined },
        replace: true,
        state: { from: location.href } as never,
      });
    try {
      const me = await getMeFn();
      return { me };
    } catch {
      await supabase.auth.signOut();
      throw redirect({ to: "/auth", search: { motivo: "inativo" } });
    }
  },
  component: Shell,
});

type NavItem = {
  label: string;
  icon: LucideIcon;
  to?: "/painel" | "/usuarios" | "/auditoria" | "/fornecedores" | "/chips" | "/clientes" | "/conferencias" | "/feriados" | "/importacao";
  perm?: Permission;
};
const NAV: NavItem[] = [
  { label: "Painel", icon: LayoutDashboard, to: "/painel" },
  { label: "Chips", icon: Cpu, to: "/chips", perm: "chips.editar" },
  { label: "Fornecedores", icon: Truck, to: "/fornecedores", perm: "fornecedores.editar" },
  { label: "Clientes", icon: Building2, to: "/clientes", perm: "clientes.editar" },
  { label: "Conferências", icon: ClipboardCheck, to: "/conferencias", perm: "conferencias.editar" },
  { label: "Feriados", icon: ClipboardCheck, to: "/feriados", perm: "feriados.gerenciar" },
  { label: "Importar / Exportar", icon: FileSpreadsheet, to: "/importacao", perm: "chips.editar" },
  { label: "Usuários", icon: Users, to: "/usuarios", perm: "usuarios.gerenciar" },
  { label: "Auditoria", icon: ScrollText, to: "/auditoria", perm: "auditoria.ler" },
];

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const { me } = Route.useRouteContext();
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav className="space-y-1">
      {NAV.filter((n) => !n.perm || can(me.role, n.perm)).map((n) => {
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
        const active = path.startsWith(n.to);
        return (
          <Link
            key={n.label}
            to={n.to}
            onClick={onNavigate}
            className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
              active
                ? "bg-sidebar-primary text-sidebar-primary-foreground"
                : "text-sidebar-foreground/85 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            }`}
          >
            <Icon className="h-4 w-4" />
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

function Shell() {
  const { me } = Route.useRouteContext();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  async function logout() {
    await supabase.auth.signOut();
    navigate({ to: "/auth", search: { motivo: undefined } });
  }
  const roleLabel = me.role === "administrador" ? "Administrador" : "Colaborador";
  return (
    <div className="min-h-screen bg-background lg:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col bg-sidebar p-4 lg:flex">
        <div className="mb-8 px-2 pt-2">
          <Logo inverted />
        </div>
        <NavList />
      </aside>
      <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur sm:px-6">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Abrir menu">
              <Menu className="h-5 w-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 border-0 bg-sidebar p-4">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <div className="mb-8 px-2 pt-2">
              <Logo inverted />
            </div>
            <NavList onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
        <div className="flex-1" />
        <div className="hidden text-right sm:block">
          <div className="text-sm font-semibold leading-tight">{me.full_name}</div>
          <div className="text-xs text-muted-foreground">@{me.username}</div>
        </div>
        <Badge variant={me.role === "administrador" ? "default" : "secondary"}>{roleLabel}</Badge>
        <Button variant="outline" size="sm" onClick={logout}>
          <LogOut className="mr-1.5 h-4 w-4" /> Sair
        </Button>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
