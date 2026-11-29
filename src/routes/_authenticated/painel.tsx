import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Building2,
  ClipboardCheck,
  Cpu,
  FileSpreadsheet,
  ScrollText,
  Truck,
  Users,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { can } from "@/lib/user-rules";

export const Route = createFileRoute("/_authenticated/painel")({
  head: () => ({
    meta: [
      { title: "Painel | CarBlock Chips M2M" },
      { name: "description", content: "Visão inicial do sistema de chips M2M." },
      { property: "og:title", content: "Painel | CarBlock Chips M2M" },
      { property: "og:description", content: "Visão inicial do sistema de chips M2M." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Painel,
});

const FUTURE = [
  { label: "Importar / Exportar", icon: FileSpreadsheet, desc: "Planilhas de entrada e saída." },
];

function Painel() {
  const { me } = Route.useRouteContext();
  const isAdmin = can(me.role, "usuarios.gerenciar");
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Olá, {me.full_name.split(" ")[0]}
        </h1>
        <p className="mt-1 text-muted-foreground">
          Bem-vindo ao Cadastro de Chips M2M da CarBlock.
        </p>
      </div>
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Cadastros
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Link to="/conferencias">
            <Card className="transition-colors hover:border-primary">
              <CardContent className="flex items-center gap-4 p-5">
                <ClipboardCheck className="h-6 w-6 text-primary" />
                <div>
                  <div className="font-semibold">Conferências</div>
                  <div className="text-sm text-muted-foreground">
                    Cancelamentos, prazos e verificações.
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>
          <Link to="/clientes">
            <Card className="transition-colors hover:border-primary">
              <CardContent className="flex items-center gap-4 p-5">
                <Building2 className="h-6 w-6 text-primary" />
                <div>
                  <div className="font-semibold">Clientes</div>
                  <div className="text-sm text-muted-foreground">
                    Clientes, veículos e linhas vinculadas.
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>
          <Link to="/chips">
            <Card className="transition-colors hover:border-primary">
              <CardContent className="flex items-center gap-4 p-5">
                <Cpu className="h-6 w-6 text-primary" />
                <div>
                  <div className="font-semibold">Chips M2M</div>
                  <div className="text-sm text-muted-foreground">
                    Linhas, ativação, cancelamento e histórico.
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>
          <Link to="/fornecedores">
            <Card className="transition-colors hover:border-primary">
              <CardContent className="flex items-center gap-4 p-5">
                <Truck className="h-6 w-6 text-primary" />
                <div>
                  <div className="font-semibold">Fornecedores</div>
                  <div className="text-sm text-muted-foreground">
                    Fornecedores de chips e operadoras/MVNOs atendidas.
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>
        </div>
      </section>
      {isAdmin && (
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Administração
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Link to="/usuarios">
              <Card className="transition-colors hover:border-primary">
                <CardContent className="flex items-center gap-4 p-5">
                  <Users className="h-6 w-6 text-primary" />
                  <div>
                    <div className="font-semibold">Usuários</div>
                    <div className="text-sm text-muted-foreground">
                      Criar, editar, desativar e reativar contas.
                    </div>
                  </div>
                </CardContent>
              </Card>
            </Link>
            <Link to="/auditoria">
              <Card className="transition-colors hover:border-primary">
                <CardContent className="flex items-center gap-4 p-5">
                  <ScrollText className="h-6 w-6 text-primary" />
                  <div>
                    <div className="font-semibold">Auditoria</div>
                    <div className="text-sm text-muted-foreground">
                      Histórico de ações administrativas.
                    </div>
                  </div>
                </CardContent>
              </Card>
            </Link>
          </div>
        </section>
      )}
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Módulos em desenvolvimento
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FUTURE.map((m) => (
            <Card key={m.label} aria-disabled="true" className="border-dashed opacity-70">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <m.icon className="h-5 w-5 text-muted-foreground" />
                  <span className="rounded bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Indisponível
                  </span>
                </div>
                <div className="mt-3 font-semibold">{m.label}</div>
                <div className="text-sm text-muted-foreground">{m.desc}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
