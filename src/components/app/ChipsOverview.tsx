import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  PackageX,
  RotateCcw,
  Send,
  ShieldOff,
  Truck,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import { stockSummaryFn } from "@/lib/api/chips.functions";
import { stockBoardFn } from "@/lib/api/suppliers.functions";
import { CHIP_LABELS, chipFilterSchema, type ChipStatus } from "@/lib/chip-rules";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

type Chave =
  | "disponiveis"
  | "aguardando"
  | "em_uso"
  | "ativos"
  | "em_cancelamento"
  | "reativacao"
  | "inativos"
  | "descartados";

type Cartao = {
  chave: Chave;
  titulo: string;
  ajuda: string;
  Icone: LucideIcon;
  cor: string;
  fundo: string;
  borda: string;
  status?: ChipStatus;
};

/**
 * Um painel só, sem repetição.
 *
 * Antes a tela mostrava "Ativos 2.798" num bloco e, logo abaixo,
 * "Ativas sem vínculo 2.796" + "Ativas com vínculo 2" no outro: o mesmo número
 * duas vezes, sem dizer o que cada um significava. Aqui cada cartão tem um
 * número que não se repete em outro lugar, com a explicação ao lado.
 */
export function ChipsOverview() {
  const getStock = useServerFn(stockSummaryFn);
  const getBoard = useServerFn(stockBoardFn);

  const stock = useQuery({
    queryKey: ["chips", "stock-summary"],
    queryFn: () => getStock(),
    refetchInterval: 15000,
  });
  const board = useQuery({
    queryKey: ["stock-board"],
    queryFn: () => getBoard(),
    refetchInterval: 60000,
    staleTime: 20000,
  });

  if (stock.isPending)
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-xl" />
        ))}
      </div>
    );

  const s = stock.data;
  const resumo = board.data?.resumo;

  const contas: Record<Chave, number> = {
    disponiveis: resumo?.disponiveis ?? s?.unlinked ?? 0,
    aguardando: resumo?.aguardando ?? s?.available ?? 0,
    em_uso: s?.linked ?? 0,
    ativos: (s?.linked ?? 0) + (s?.unlinked ?? 0),
    em_cancelamento: s?.canceling ?? 0,
    reativacao: s?.reactivating ?? 0,
    inativos: s?.inactive ?? 0,
    descartados: s?.discarded ?? 0,
  };

  const total =
    (s?.available ?? 0) +
    (s?.reserved ?? 0) +
    (s?.linked ?? 0) +
    (s?.unlinked ?? 0) +
    (s?.canceling ?? 0) +
    (s?.canceled ?? 0) +
    (s?.reactivating ?? 0) +
    (s?.inactive ?? 0) +
    (s?.discarded ?? 0);

  const principais: Cartao[] = [
    {
      chave: "disponiveis",
      titulo: "Prontas para vender",
      ajuda: "Ativas, sem cliente e sem revendedor",
      Icone: Warehouse,
      cor: "text-emerald-700 dark:text-emerald-400",
      fundo: "bg-emerald-50 dark:bg-emerald-950/30",
      borda: "border-emerald-200 dark:border-emerald-900",
      status: "ativo",
    },
    {
      chave: "aguardando",
      titulo: "Aguardando ativação",
      ajuda: "No estoque, ainda não ativadas",
      Icone: Clock,
      cor: "text-blue-700 dark:text-blue-400",
      fundo: "bg-blue-50 dark:bg-blue-950/30",
      borda: "border-blue-200 dark:border-blue-900",
      status: "aguardando_ativacao",
    },
    {
      chave: "em_uso",
      titulo: "Em uso (com titular)",
      ajuda: "Vinculadas a cliente ou revendedor",
      Icone: Truck,
      cor: "text-violet-700 dark:text-violet-400",
      fundo: "bg-violet-50 dark:bg-violet-950/30",
      borda: "border-violet-200 dark:border-violet-900",
      status: "ativo",
    },
    {
      chave: "ativos",
      titulo: "Total de ativas",
      ajuda: "Em uso + prontas para vender",
      Icone: Activity,
      cor: "text-teal-700 dark:text-teal-400",
      fundo: "bg-teal-50 dark:bg-teal-950/30",
      borda: "border-teal-200 dark:border-teal-900",
      status: "ativo",
    },
  ];

  const outros: Cartao[] = [
    {
      chave: "em_cancelamento",
      titulo: CHIP_LABELS.em_cancelamento,
      ajuda: "Aguardando conferência de 72h",
      Icone: Send,
      cor: "text-amber-700 dark:text-amber-400",
      fundo: "bg-amber-50 dark:bg-amber-950/30",
      borda: "border-amber-200 dark:border-amber-900",
      status: "em_cancelamento",
    },
    {
      chave: "reativacao",
      titulo: CHIP_LABELS.reativacao_solicitada,
      ajuda: "Esperando resposta da operadora",
      Icone: RotateCcw,
      cor: "text-indigo-700 dark:text-indigo-400",
      fundo: "bg-indigo-50 dark:bg-indigo-950/30",
      borda: "border-indigo-200 dark:border-indigo-900",
      status: "reativacao_solicitada",
    },
    {
      chave: "inativos",
      titulo: CHIP_LABELS.inativo,
      ajuda: "Podem ser ativadas, vinculadas ou enviadas para cancelamento",
      Icone: ShieldOff,
      cor: "text-slate-700 dark:text-slate-300",
      fundo: "bg-slate-100 dark:bg-slate-900/50",
      borda: "border-slate-300 dark:border-slate-800",
      status: "inativo",
    },
    {
      chave: "descartados",
      titulo: CHIP_LABELS.descartado,
      ajuda: "Baixa definitiva, fora de circulação",
      Icone: PackageX,
      cor: "text-rose-700 dark:text-rose-400",
      fundo: "bg-rose-50 dark:bg-rose-950/30",
      borda: "border-rose-200 dark:border-rose-900",
      status: "descartado",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Situação das linhas
        </h2>
        <p className="text-xs text-muted-foreground">
          {total.toLocaleString("pt-BR")} chips no total · atualiza a cada 15s
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {principais.map(({ chave, titulo, ajuda, Icone, cor, fundo, borda, status }) => (
          <Link key={chave} to="/chips" search={status ? chipFilterSchema.parse({ status }) : {}}>
            <Card className={cn("h-full border transition-shadow hover:shadow-md", borda, fundo)}>
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-tight">{titulo}</p>
                    <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">
                      {ajuda}
                    </p>
                  </div>
                  <Icone className={cn("h-5 w-5 shrink-0", cor)} />
                </div>
                <p className={cn("mt-3 text-3xl font-bold tabular-nums", cor)}>
                  {contas[chave].toLocaleString("pt-BR")}
                </p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {outros.map(({ chave, titulo, ajuda, Icone, cor, fundo, borda, status }) => {
          const zero = contas[chave] === 0;
          return (
            <Link key={chave} to="/chips" search={status ? chipFilterSchema.parse({ status }) : {}}>
              <Card
                className={cn(
                  "h-full border transition-shadow hover:shadow-md",
                  zero ? "bg-card" : cn(borda, fundo),
                )}
              >
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p
                        className={cn(
                          "text-sm font-semibold leading-tight",
                          zero && "text-muted-foreground",
                        )}
                      >
                        {titulo}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">
                        {ajuda}
                      </p>
                    </div>
                    <Icone
                      className={cn("h-5 w-5 shrink-0", zero ? "text-muted-foreground" : cor)}
                    />
                  </div>
                  <p
                    className={cn(
                      "mt-3 text-3xl font-bold tabular-nums",
                      zero ? "text-muted-foreground" : cor,
                    )}
                  >
                    {contas[chave].toLocaleString("pt-BR")}
                  </p>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      {resumo && resumo.abaixo > 0 && (
        <Card className="border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/30">
          <CardContent className="flex flex-wrap items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
            <p className="flex-1 text-sm font-medium text-red-800 dark:text-red-200">
              <strong>{resumo.abaixo}</strong>{" "}
              {resumo.abaixo === 1
                ? "combinação de fornecedor e operadora está"
                : "combinações de fornecedor e operadora estão"}{" "}
              no mínimo ou abaixo do estoque.
              {resumo.zerados > 0 && (
                <>
                  {" "}
                  <strong>{resumo.zerados}</strong>{" "}
                  {resumo.zerados === 1 ? "está zerada" : "estão zeradas"}.
                </>
              )}
            </p>
            <Button asChild size="sm" variant="outline">
              <Link to="/estoque">
                Ver o estoque <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
