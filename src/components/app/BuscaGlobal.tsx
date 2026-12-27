import { useSearchReady } from "@/lib/use-search-ready";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { plural } from "@/lib/utils";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChipCustomerDetails } from "./CustomerDialogs";
import { atualizarIndicadoresDeChips } from "@/lib/chip-sync";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search, Cpu, Building2, Store, CornerDownLeft } from "lucide-react";
import { buscaGlobalFn } from "@/lib/api/search.functions";
import { chipFilterSchema } from "@/lib/chip-rules";
import { customerFilter } from "@/lib/customer-rules";

/**
 * Busca do topo.
 *
 * Antes só encontrava o nome de um módulo do menu. Agora encontra o dado:
 * ICCID e número da linha, IMEI do rastreador, placa do veículo, nome,
 * e-mail, CPF/CNPJ e telefone de cliente e revendedor.
 *
 * Os módulos continuam aparecendo (quem digita "feriados" quer a tela),
 * mas vêm depois do dado — quem digita um ICCID não quer um menu.
 */

const MODULOS: { label: string; to: string }[] = [
  { label: "Dashboard", to: "/painel" },
  { label: "Chips M2M", to: "/chips" },
  { label: "Estoque", to: "/estoque" },
  { label: "Cancelamentos", to: "/cancelamentos" },
  { label: "Reativação", to: "/reativacao" },
  { label: "Fornecedores", to: "/fornecedores" },
  { label: "Clientes", to: "/clientes" },
  { label: "Revendedores", to: "/revendedores" },
  { label: "Conferências", to: "/conferencias" },
  { label: "Importar / Exportar", to: "/importacao" },
  { label: "Tarefas do dia", to: "/tarefas" },
  { label: "Minha agenda", to: "/agenda" },
  { label: "Feriados", to: "/feriados" },
  { label: "Colaboradores", to: "/usuarios" },
  { label: "Histórico", to: "/auditoria" },
  { label: "Configurações", to: "/configuracoes" },
];

/** Formata CPF/CNPJ para leitura, sem inventar dígito. */
function docCurto(doc: string | null): string {
  if (!doc) return "";
  const d = doc.replace(/\D/g, "");
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  return doc;
}

export function BuscaGlobal() {
  const [mobile, setMobile] = useState(false);
  const qc = useQueryClient();
  const [clienteId, setClienteId] = useState<string | null>(null);
  function openCustomer(id: string) {
    setMobile(false);
    setClienteId(id);
  }
  return (
    <>
      <div className="relative ml-auto hidden w-64 lg:block xl:w-80">
        <SearchBox onCustomer={openCustomer} />
      </div>
      <Dialog open={mobile} onOpenChange={setMobile}>
        <DialogTrigger asChild>
          <button
            type="button"
            className="grid size-10 shrink-0 place-items-center rounded-md hover:bg-accent lg:hidden"
            aria-label="Abrir busca global"
          >
            <Search className="size-5" />
          </button>
        </DialogTrigger>
        <DialogContent aria-describedby={undefined} className="top-4 translate-y-0 p-4">
          <DialogTitle>Busca global</DialogTitle>
          <SearchBox mobile onCustomer={openCustomer} onExit={() => setMobile(false)} />
        </DialogContent>
      </Dialog>
      {clienteId && (
        <ChipCustomerDetails
          id={clienteId}
          onClose={() => setClienteId(null)}
          onSaved={() => atualizarIndicadoresDeChips(qc)}
        />
      )}
    </>
  );
}
function SearchBox({
  mobile = false,
  onCustomer,
  onExit,
}: {
  mobile?: boolean;
  onCustomer: (id: string) => void;
  onExit?: () => void;
}) {
  const [termo, setTermo] = useState("");
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement | null>(null);
  function abrirCliente(id: string) {
    setAberto(false);
    onCustomer(id);
  }
  const navigate = useNavigate();
  const buscar = useServerFn(buscaGlobalFn);

  const limpo = termo.trim();
  const ready = useSearchReady(limpo);
  const q = useQuery({
    queryKey: ["busca-global", limpo],
    queryFn: () => buscar({ data: { q: limpo } }),
    enabled: aberto && ready && limpo.length >= 2,
    staleTime: 15_000,
  });

  // Fecha ao clicar fora.
  useEffect(() => {
    if (!aberto || mobile) return;
    function fora(e: MouseEvent) {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto, mobile]);

  const modulos = limpo
    ? MODULOS.filter((m) =>
        m.label.toLocaleLowerCase("pt-BR").includes(limpo.toLocaleLowerCase("pt-BR")),
      )
    : [];
  const chips = q.data?.chips ?? [];
  const clientes = q.data?.clientes ?? [];
  const revendedores = q.data?.revendedores ?? [];
  const temDado = chips.length + clientes.length + revendedores.length > 0;
  const nada = limpo.length >= 2 && q.isSuccess && !temDado && !modulos.length;

  function irPara(destino: string, consulta = limpo) {
    setAberto(false);
    setTermo("");
    onExit?.();
    if (destino === "/chips")
      void navigate({ to: "/chips", search: chipFilterSchema.parse({ q: consulta }) });
    else if (destino === "/clientes")
      void navigate({ to: "/clientes", search: customerFilter.parse({ q: consulta }) });
    else void navigate({ to: destino as never });
  }

  return (
    <div ref={caixa} className="relative min-w-0">
      <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
      <input
        aria-label="Buscar linha, ICCID, IMEI, placa, cliente"
        placeholder="Linha, ICCID, IMEI, placa, cliente…"
        className="h-10 w-full rounded-lg border bg-background pl-9 pr-3 text-sm"
        maxLength={100}
        type="search"
        value={termo}
        onChange={(e) => {
          setTermo(e.target.value);
          setAberto(true);
        }}
        onFocus={() => setAberto(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setAberto(false);
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            if (!aberto || !ready || q.isPending) {
              setAberto(true);
              return;
            }
            // Enter abre a lista já filtrada pelo que foi digitado.
            if (chips.length) irPara("/chips");
            else if (clientes.length === 1) abrirCliente(clientes[0]!.id);
            else if (clientes.length) irPara("/clientes");
            else if (revendedores.length === 1) irPara(`/revendedores/${revendedores[0]!.id}`);
            else if (modulos.length) irPara(modulos[0]!.to);
          }
        }}
      />

      {aberto && limpo.length >= 2 && (
        <div
          className={
            mobile
              ? "mt-2 max-h-[55dvh] overflow-y-auto overscroll-contain"
              : "absolute right-0 top-full z-50 mt-1 max-h-[70vh] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border bg-card p-2 shadow-lg"
          }
        >
          {q.isPending && <p className="p-2 text-xs text-muted-foreground">Buscando…</p>}
          {q.isError && (
            <p className="p-2 text-xs text-destructive">
              Não foi possível buscar.{" "}
              <button className="underline" type="button" onClick={() => q.refetch()}>
                Tentar novamente
              </button>
            </p>
          )}

          {chips.length > 0 && (
            <div className="mb-2">
              <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Linhas ({chips.length})
              </p>
              {chips.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => irPara("/chips", c.iccid)}
                  className="flex w-full items-start gap-2 rounded-lg p-2 text-left text-sm hover:bg-accent"
                >
                  <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium tabular-nums">
                      {c.msisdn || c.iccid}
                      {c.vehicle_plate ? (
                        <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[11px] font-semibold">
                          {c.vehicle_plate}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                      ICCID {c.iccid}
                      {c.imei ? ` · IMEI ${c.imei}` : ""}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {c.status} · {c.operadora} · {c.fornecedor}
                      {c.cliente ? ` · ${c.cliente}` : ""}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {clientes.length > 0 && (
            <div className="mb-2">
              <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Clientes ({clientes.length})
              </p>
              {clientes.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => abrirCliente(c.id)}
                  className="flex w-full items-start gap-2 rounded-lg p-2 text-left text-sm hover:bg-accent"
                >
                  <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{c.nome}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {[docCurto(c.document), c.email, c.phone, plural(c.linhas, "linha")]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {revendedores.length > 0 && (
            <div className="mb-2">
              <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Revendedores ({revendedores.length})
              </p>
              {revendedores.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => irPara(`/revendedores/${r.id}`)}
                  className="flex w-full items-start gap-2 rounded-lg p-2 text-left text-sm hover:bg-accent"
                >
                  <Store className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{r.nome}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {[docCurto(r.document), r.email, r.phone, plural(r.linhas, "linha")]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {modulos.length > 0 && (
            <div className={temDado ? "border-t pt-1" : ""}>
              <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Telas
              </p>
              {modulos.slice(0, 4).map((m) => (
                <Link
                  key={m.label}
                  to={m.to as never}
                  onClick={() => {
                    onExit?.();
                    setTermo("");
                    setAberto(false);
                  }}
                  className="block rounded-lg p-2 text-sm hover:bg-accent"
                >
                  {m.label}
                </Link>
              ))}
            </div>
          )}

          {nada && (
            <p className="p-3 text-center text-xs text-muted-foreground">
              Nada encontrado para “{limpo}”. Tente parte do ICCID, do IMEI, da placa ou do nome.
            </p>
          )}

          {temDado && (
            <p className="mt-1 flex items-center gap-1 border-t px-2 pt-2 text-[11px] text-muted-foreground">
              <CornerDownLeft className="h-3 w-3" /> Enter abre a lista completa do primeiro
              resultado
            </p>
          )}
        </div>
      )}
    </div>
  );
}
