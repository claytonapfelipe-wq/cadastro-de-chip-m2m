/**
 * Cabeçalho de tela do sistema.
 *
 * Um só desenho para todas as telas, no estilo do modelo que o Clayton
 * aprovou: rótulo pequeno em maiúsculas, título grande, uma linha explicando
 * o que a tela resolve e os botões à direita.
 *
 * Existe por um motivo prático: antes cada tela montava o próprio
 * `<h1 className="text-2xl font-bold">` e os botões ao lado, cada uma com um
 * espaçamento diferente. Mudar o padrão exigia mexer em 9 arquivos.
 *
 * A linha de explicação não é enfeite: é o que responde "para que serve esta
 * tela" para quem entra pela primeira vez — inclusive o próprio dono, quando
 * volta depois de semanas.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function CabecalhoTela({
  rotulo,
  titulo,
  descricao,
  acoes,
  className,
}: {
  /** Grupo da tela: "Cadastros", "Operação", "Administração". */
  rotulo?: string;
  titulo: string;
  descricao?: ReactNode;
  /** Botões do canto direito. */
  acoes?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-start justify-between gap-3 border-b pb-4",
        className,
      )}
    >
      <div className="min-w-0">
        {rotulo && (
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {rotulo}
          </p>
        )}
        <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-foreground">{titulo}</h1>
        {descricao && (
          <div className="mt-1 max-w-2xl text-sm leading-snug text-muted-foreground">
            {descricao}
          </div>
        )}
      </div>
      {acoes && <div className="flex shrink-0 flex-wrap items-center gap-2">{acoes}</div>}
    </div>
  );
}

/**
 * Cartão de número, usado no topo das telas de lista.
 *
 * O `destaque` pinta o número quando ele pede atenção (abaixo do mínimo,
 * cancelados). Sem isso, todo cartão fica com o mesmo peso e o olho não sabe
 * onde olhar primeiro.
 */
export function CartaoNumero({
  rotulo,
  valor,
  nota,
  destaque,
  carregando,
}: {
  rotulo: string;
  valor: number | string | null | undefined;
  nota?: string;
  destaque?: "bom" | "atencao" | "ruim" | "neutro";
  carregando?: boolean;
}) {
  const cor =
    destaque === "bom"
      ? "text-emerald-700 dark:text-emerald-400"
      : destaque === "atencao"
        ? "text-amber-700 dark:text-amber-400"
        : destaque === "ruim"
          ? "text-rose-700 dark:text-rose-400"
          : "";

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {rotulo}
      </div>
      <div className={cn("mt-1 text-2xl font-bold tabular-nums", cor)}>
        {carregando ? "—" : (valor ?? 0)}
      </div>
      {nota && <div className="mt-0.5 text-[11px] text-muted-foreground">{nota}</div>}
    </div>
  );
}
