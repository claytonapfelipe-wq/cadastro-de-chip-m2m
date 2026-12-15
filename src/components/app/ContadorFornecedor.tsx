/**
 * Contador de chips de um fornecedor.
 *
 * Duas formas, para os dois lugares onde ele aparece:
 *
 * `ContadorFornecedor` — na lista de fornecedores. Um número grande e a
 * quebra curta embaixo (ativos, aguardando, cancelados). Clicar em qualquer
 * número leva à tela de Chips já filtrada por aquele fornecedor e situação:
 * o contador não só informa, ele abre a lista.
 *
 * `DetalheChipsFornecedor` — dentro do cadastro do fornecedor, aberto por
 * operadora. É o mesmo número, só que destrinchado, para o Clayton saber de
 * onde vem cada linha antes de decidir o que fazer.
 *
 * Regra que vale nos dois: número zero fica em cinza e não é clique. Um
 * botão "0" que abre uma lista vazia só faz a pessoa perder tempo.
 */
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { detalheFornecedorFn } from "@/lib/api/suppliers.functions";
import { cn, plural } from "@/lib/utils";
import type { ContagemFornecedor } from "@/lib/api/suppliers.server";

/** Situação do chip, como a tela de Chips chama. */
type Situacao = "ativo" | "aguardando_ativacao" | "cancelado" | "em_cancelamento" | "inativo" | "descartado";

/** Item da quebra: rótulo, número e para onde o clique leva. */
type Item = {
  rotulo: string;
  valor: number;
  situacao?: Situacao;
  /** "disponivel" filtra ativo E sem vínculo — não é uma situação do banco. */
  disponivel?: boolean;
  cor: string;
};

function itensDaContagem(c: ContagemFornecedor): Item[] {
  return [
    { rotulo: "Ativos", valor: c.ativo, situacao: "ativo", cor: "text-emerald-700" },
    { rotulo: "Aguardando", valor: c.aguardando, situacao: "aguardando_ativacao", cor: "text-indigo-700" },
    { rotulo: "Cancelados", valor: c.cancelado, situacao: "cancelado", cor: "text-rose-700" },
    { rotulo: "Inativos", valor: c.inativo, situacao: "inativo", cor: "text-muted-foreground" },
  ];
}

/**
 * Um número do contador. Com `para`, vira link para a lista filtrada; sem,
 * fica só como informação (é o caso do zero).
 */
function Numero({
  item,
  supplierId,
  grande = false,
}: {
  item: Item;
  supplierId: string;
  grande?: boolean;
}) {
  const conteudo = (
    <>
      <span
        className={cn(
          "block font-bold tabular-nums leading-none",
          grande ? "text-2xl" : "text-sm",
          item.valor === 0 ? "text-muted-foreground/50" : item.cor,
        )}
      >
        {item.valor.toLocaleString("pt-BR")}
      </span>
      <span className="mt-1 block text-[10px] uppercase tracking-wide text-muted-foreground">
        {item.rotulo}
      </span>
    </>
  );

  if (!item.valor) return <div className="text-center">{conteudo}</div>;

  return (
    <Link
      to="/chips"
      search={{
        supplier: supplierId,
        ...(item.situacao ? { status: item.situacao } : {}),
      }}
      title={`Ver ${plural(item.valor, "chip")} em ${item.rotulo.toLowerCase()}`}
      className="group block rounded-md px-1 py-0.5 text-center transition-colors hover:bg-accent"
    >
      {conteudo}
    </Link>
  );
}

/**
 * O contador da lista de fornecedores.
 *
 * Mostra o total em destaque e três números embaixo. O total em si não é
 * clique (não existe tela de "todos" por fornecedor que faça sentido aqui);
 * os números de situação são.
 */
export function ContadorFornecedor({
  contagem,
  carregando,
}: {
  contagem: ContagemFornecedor | undefined;
  carregando?: boolean;
}) {
  if (carregando || !contagem) {
    return (
      <div className="flex h-[62px] items-center justify-center text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    );
  }

  const itens = itensDaContagem(contagem);

  return (
    <div className="min-w-[186px]">
      <div className="flex items-baseline gap-1.5">
        <span className="text-2xl font-bold tabular-nums leading-none">
          {contagem.total.toLocaleString("pt-BR")}
        </span>
        <span className="text-[11px] text-muted-foreground">
          {contagem.total === 1 ? "chip" : "chips"}
        </span>
        {contagem.disponivel > 0 && contagem.disponivel !== contagem.ativo && (
          <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-[10px] font-normal">
            {contagem.disponivel.toLocaleString("pt-BR")} livres
          </Badge>
        )}
      </div>
      <div className="mt-2 grid grid-cols-4 gap-0.5">
        {itens.map((i) => (
          <Numero key={i.rotulo} item={i} supplierId={contagem.supplier_id} />
        ))}
      </div>
    </div>
  );
}

/**
 * O detalhe dentro do cadastro do fornecedor.
 *
 * Cada operadora é uma faixa com os mesmos números, para responder "de onde
 * vêm essas linhas?" sem sair da tela. Os números continuam clicáveis: quem
 * está editando o fornecedor muitas vezes quer abrir a lista na hora.
 */
export function DetalheChipsFornecedor({ supplierId }: { supplierId: string }) {
  const buscar = useServerFn(detalheFornecedorFn);
  const q = useQuery({
    queryKey: ["fornecedor-chips", supplierId],
    queryFn: () => buscar({ data: { id: supplierId } }),
    staleTime: 30_000,
  });

  if (q.isLoading) {
    return (
      <div className="flex items-center gap-2 rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Contando os chips deste fornecedor…
      </div>
    );
  }

  if (q.error || !q.data) {
    return (
      <div className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
        Não foi possível contar os chips agora. O resto do cadastro continua funcionando.
      </div>
    );
  }

  const d = q.data;

  return (
    <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
      {/* Resumo do fornecedor inteiro */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {itensDaContagem({ ...d, operadoras: [] }).map((i) => (
          <div key={i.rotulo} className="rounded-md border bg-card px-2.5 py-2">
            <Numero item={i} supplierId={supplierId} grande />
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span>
          <b className="text-foreground tabular-nums">{d.disponivel.toLocaleString("pt-BR")}</b>{" "}
          livres para vender
        </span>
        {d.com_cliente > 0 && (
          <span>
            <b className="text-foreground tabular-nums">{d.com_cliente.toLocaleString("pt-BR")}</b>{" "}
            com cliente
          </span>
        )}
        {d.sem_imei > 0 && (
          <span>
            <b className="text-foreground tabular-nums">{d.sem_imei.toLocaleString("pt-BR")}</b> sem
            IMEI
          </span>
        )}
        {d.sem_custo > 0 && (
          <span className="text-amber-700">
            <b className="tabular-nums">{d.sem_custo.toLocaleString("pt-BR")}</b> sem custo
          </span>
        )}
        {d.custo_mes_cents > 0 && (
          <span>
            Custo/mês:{" "}
            <b className="text-foreground tabular-nums">
              {(d.custo_mes_cents / 100).toLocaleString("pt-BR", {
                style: "currency",
                currency: "BRL",
              })}
            </b>
          </span>
        )}
      </div>

      {/* Quebra por operadora */}
      {d.operadoras.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Por operadora
          </p>
          {d.operadoras.map((o) => (
            <div
              key={o.carrier_id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border bg-card px-2.5 py-1.5"
            >
              <div className="min-w-0">
                <div className="truncate text-xs font-medium">{o.carrier_name}</div>
                <div className="text-[10px] text-muted-foreground">
                  {o.total.toLocaleString("pt-BR")} chip{o.total === 1 ? "" : "s"} ·{" "}
                  {o.disponivel.toLocaleString("pt-BR")} livre{o.disponivel === 1 ? "" : "s"}
                </div>
              </div>
              <div className="flex items-center gap-2.5 text-right">
                <Valor rotulo="Ativos" valor={o.ativo} cor="text-emerald-700" />
                <Valor rotulo="Aguard." valor={o.aguardando} cor="text-indigo-700" />
                <Valor rotulo="Cancel." valor={o.cancelado} cor="text-rose-700" />
                <Valor rotulo="Inativos" valor={o.inativo} cor="text-muted-foreground" />
                <Link
                  to="/chips"
                  search={{ supplier: supplierId, carrier: o.carrier_id }}
                  className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  title={`Abrir os chips da ${o.carrier_name}`}
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Este fornecedor ainda não tem nenhum chip cadastrado.
        </p>
      )}
    </div>
  );
}

function Valor({ rotulo, valor, cor }: { rotulo: string; valor: number; cor: string }) {
  return (
    <div className="min-w-[38px] text-center">
      <div
        className={cn(
          "text-xs font-semibold tabular-nums",
          valor === 0 ? "text-muted-foreground/40" : cor,
        )}
      >
        {valor.toLocaleString("pt-BR")}
      </div>
      <div className="text-[9px] uppercase tracking-wide text-muted-foreground">{rotulo}</div>
    </div>
  );
}
