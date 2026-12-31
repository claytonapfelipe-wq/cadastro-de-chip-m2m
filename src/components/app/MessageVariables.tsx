import { useState, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { variablesFn, type Variable } from "@/lib/api/variables.functions";
const modes = {
  lista: "Lista de equipamentos",
  campo: "Campo do cadastro",
  quantidade: "Contagem",
  soma: "Cálculo",
  texto: "Texto fixo",
};
const filters = {
  ativo: "Ativos",
  todos: "Todos os vinculados",
  cancelado: "Cancelados",
  inativo: "Inativos",
  em_cancelamento: "Em cancelamento",
  aguardando_ativacao: "Aguardando ativação",
  reativacao_solicitada: "Reativação solicitada",
};
const sources = {
  nome: "Nome",
  telefone: "Telefone",
  email: "E-mail",
  documento: "CPF / CNPJ",
  chips: "Número de chips",
  placas: "Placas distintas",
  mensal: "Soma mensal dos chips (valor do ciclo ÷ meses)",
  venda: "Quantidade de chips × preço unitário do revendedor",
};
const fields = ["indice", "placa", "veiculo", "linha", "imei", "iccid", "rastreador", "status"];
const box = "rounded-2xl border bg-card p-5 space-y-4 min-w-0";
const field = "block w-full my-1 rounded-lg bg-background border p-2";
const initial: Variable = {
  kind: "revendedor",
  code: "",
  title: "",
  mode: "lista",
  filter: "ativo",
  pattern: "{{placa}} · {{imei}}",
  source: "chips",
  separator: "linha",
  active: true,
  revision: 0,
};
export function PrintPreview({ value }: { value: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => {
        const w = window.open("", "_blank");
        if (!w) {
          window.alert("Permita abrir a prévia de impressão neste navegador.");
          return;
        }
        w.opener = null;
        w.document.title = "CarBlock — Prévia";
        const pre = w.document.createElement("div");
        pre.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.5 sans-serif";
        pre.textContent = value;
        w.document.body.appendChild(pre);
        w.print();
      }}
    >
      Imprimir ou salvar PDF
    </Button>
  );
}
export function MessageVariables({
  items,
  clients,
  models,
}: {
  items: Variable[];
  clients: { id: string; name: string; kind: string; email?: string | null | undefined }[];
  models: { kind: string; body: string; name: string; subject: string }[];
}) {
  const [v, set] = useState(initial),
    [recipient, choose] = useState(""),
    [search, find] = useState(""),
    [result, preview] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null),
    top = useRef<HTMLDivElement>(null);
  const call = useServerFn(variablesFn),
    cache = useQueryClient();
  const save = useMutation({
    mutationFn: (variable: Variable) => call({ data: { op: "save", variable } }),
    onSuccess: (r, x) => {
      cache.setQueryData(["msg-vars"], r.items);
      set(r.items.find((a) => a.kind === x.kind && a.code === x.code)!);
      void cache.invalidateQueries({ queryKey: ["msg-values"] });
      void cache.invalidateQueries({ queryKey: ["msg-history"] });
    },
  });
  const test = useMutation({
    mutationFn: () =>
      call({
        data: { op: "preview", variable: { ...v, code: "previa", title: "Prévia" }, recipient },
      }),
    onSuccess: (r) => preview(r.preview || "Sem dados completos para este filtro."),
  });
  const hist = useQuery({
    queryKey: ["msg-history", v.kind, v.code],
    enabled: !!v.revision,
    queryFn: async () =>
      (await call({ data: { op: "history", kind: v.kind, code: v.code } })).history,
  });
  function update(p: Partial<Variable>) {
    set({ ...v, ...p });
    preview(null);
    test.reset();
    save.reset();
  }
  function open(x: Variable) {
    update(x);
    choose("");
    top.current?.scrollIntoView({ block: "start" });
  }
  const used = models.filter(
    (m) => m.kind === v.kind && (m.subject + " " + m.body).includes("{{" + v.code + "}}"),
  );
  const src: Variable["source"][] =
    v.mode === "campo"
      ? ["nome", "telefone", "email", "documento"]
      : v.mode === "quantidade"
        ? ["chips", "placas"]
        : [v.kind === "cliente" ? "mensal" : "venda"];
  const invalid =
    v.mode === "lista"
      ? !v.pattern.includes("{{") ||
        /[{}]/.test(v.pattern.replace(/\{\{(\w+)\}\}/g, (s, k) => (fields.includes(k) ? "" : s)))
      : v.mode === "texto" && (!v.pattern.trim() || /[{}]/.test(v.pattern));
  const busy = save.isPending || test.isPending;
  return (
    <div ref={top} className="grid gap-4 xl:grid-cols-2 items-start">
      <fieldset className={box} disabled={busy}>
        <div className="flex justify-between items-center">
          <h2 className="font-semibold text-lg">
            {v.revision ? "Editar variável" : "Nova variável"}
          </h2>
          <Button variant="outline" onClick={() => open({ ...initial, kind: v.kind })}>
            Nova variável
          </Button>
        </div>
        <label className="block">
          Categoria
          <select
            className={field}
            value={v.kind}
            disabled={!!v.revision}
            onChange={(e) => {
              const kind = e.target.value as Variable["kind"];
              choose("");
              update({
                kind,
                source: v.mode === "soma" ? (kind === "cliente" ? "mensal" : "venda") : v.source,
              });
            }}
          >
            <option value="cliente">Clientes</option>
            <option value="revendedor">Revendedores</option>
          </select>
        </label>
        <label className="block">
          Nome
          <input
            className={field}
            value={v.title}
            maxLength={80}
            onChange={(e) => update({ title: e.target.value })}
          />
        </label>
        <label className="block">
          Chave sem chaves ou espaços
          <input
            disabled={!!v.revision}
            className={field}
            placeholder="placas_do_mes"
            maxLength={48}
            value={v.code}
            onChange={(e) => update({ code: e.target.value.toLowerCase().replace(/\s+/g, "_") })}
          />
        </label>
        <label className="block">
          Tipo
          <select
            className={field}
            value={v.mode}
            onChange={(e) => {
              const mode = e.target.value as Variable["mode"];
              update({
                mode,
                pattern: mode === "lista" ? initial.pattern : "",
                source:
                  mode === "campo"
                    ? "nome"
                    : mode === "soma"
                      ? v.kind === "cliente"
                        ? "mensal"
                        : "venda"
                      : "chips",
              });
            }}
          >
            {Object.entries(modes).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        {!["lista", "texto"].includes(v.mode) && (
          <label className="block">
            Informação
            <select
              className={field}
              value={v.source}
              onChange={(e) => update({ source: e.target.value as Variable["source"] })}
            >
              {src.map((k) => (
                <option key={k} value={k}>
                  {sources[k]}
                </option>
              ))}
            </select>
          </label>
        )}
        {["lista", "quantidade", "soma"].includes(v.mode) && (
          <label className="block">
            Chips vinculados
            <select
              className={field}
              value={v.filter}
              onChange={(e) => update({ filter: e.target.value as Variable["filter"] })}
            >
              {Object.entries(filters).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        )}
        {v.mode === "soma" && (
          <p>Estimativa dos chips selecionados. Exclui outros serviços e ajustes da fatura.</p>
        )}
        {v.mode === "lista" && (
          <>
            <label className="block">
              Separar itens por
              <select
                className={field}
                value={v.separator}
                onChange={(e) => update({ separator: e.target.value as Variable["separator"] })}
              >
                <option value="linha">Nova linha</option>
                <option value="bloco">Linha em branco</option>
                <option value="virgula">Vírgula</option>
              </select>
            </label>
            <div className="flex gap-1 flex-wrap">
              {fields.map((k) => (
                <button
                  key={k}
                  className="rounded-full border px-2 py-1 hover:bg-muted"
                  onClick={() => {
                    const a = area.current!,
                      s = "{{" + k + "}}",
                      i = a.selectionStart;
                    update({
                      pattern: v.pattern.slice(0, i) + s + v.pattern.slice(a.selectionEnd),
                    });
                    requestAnimationFrame(() => {
                      a.focus();
                      a.setSelectionRange(i + s.length, i + s.length);
                    });
                  }}
                >
                  {"{{" + k + "}}"}
                </button>
              ))}
            </div>
          </>
        )}
        {["lista", "texto"].includes(v.mode) && (
          <label className="block">
            {v.mode === "lista" ? "Formato de cada chip" : "Texto fixo"}
            <textarea
              className={field}
              rows={4}
              maxLength={1000}
              ref={area}
              value={v.pattern}
              onChange={(e) => update({ pattern: e.target.value })}
            />
          </label>
        )}
        {invalid && (
          <p className="text-destructive">
            Revise o texto e use apenas os campos disponíveis para este tipo.
          </p>
        )}
        <label className="block">
          <input
            type="checkbox"
            checked={v.active}
            onChange={(e) => update({ active: e.target.checked })}
          />{" "}
          Variável ativa
        </label>
        <div className="rounded-xl bg-muted p-3 space-y-2">
          <label>
            Testar sem enviar
            <select
              className={field}
              value={recipient}
              onChange={(e) => {
                choose(e.target.value);
                preview(null);
              }}
            >
              <option value="">Escolha o cadastro</option>
              {clients
                .filter((x) => x.kind === v.kind)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} · {x.email}
                  </option>
                ))}
            </select>
          </label>
          <Button
            variant="outline"
            disabled={!recipient || invalid || busy}
            onClick={() => test.mutate()}
          >
            Ver prévia
          </Button>
          {result && (
            <>
              <div className="max-h-80 overflow-auto whitespace-pre-wrap break-words">{result}</div>
              <PrintPreview value={result} />
            </>
          )}
        </div>
        {used.length > 0 && (
          <p>
            Em uso em {used.map((m) => m.name).join(", ")}. Desativar bloqueia novas programações.
            Mensagens já agendadas mantêm a prévia salva.
          </p>
        )}
        <Button
          disabled={!v.title.trim() || invalid || busy || !/^[a-z][a-z0-9_]{1,47}$/.test(v.code)}
          onClick={() => save.mutate(v)}
        >
          Salvar variável
        </Button>
        <p role="status">
          {save.error?.message || test.error?.message || (save.isSuccess ? "Variável salva." : "")}
        </p>
        {v.revision > 0 && (
          <details>
            <summary>Histórico de alterações</summary>
            {hist.data?.length
              ? hist.data.map((x) => (
                  <div className="border-t py-2" key={x.variable.revision}>
                    {x.author} ·{" "}
                    {new Date(x.created_at).toLocaleString("pt-BR", {
                      timeZone: "America/Sao_Paulo",
                    })}{" "}
                    · {x.variable.title} · {modes[x.variable.mode]} ·{" "}
                    {x.variable.active ? "Ativa" : "Inativa"}
                    <p className="whitespace-pre-wrap break-words">
                      {x.variable.pattern || sources[x.variable.source]} ·{" "}
                      {filters[x.variable.filter]}
                    </p>
                  </div>
                ))
              : "Sem alterações registradas."}
          </details>
        )}
      </fieldset>
      <div className={box}>
        <h2 className="text-lg font-semibold">Variáveis personalizadas</h2>
        <input
          className={field}
          aria-label="Buscar variável"
          placeholder="Buscar nome ou chave"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        {(["revendedor", "cliente"] as const).map((kind) => (
          <div key={kind}>
            <h3 className="font-semibold text-primary">
              {kind === "cliente" ? "Clientes" : "Revendedores"}
            </h3>
            {items
              .filter(
                (x) =>
                  x.kind === kind &&
                  (x.title + " " + x.code).toLowerCase().includes(search.toLowerCase()),
              )
              .map((x) => (
                <button
                  key={x.code}
                  disabled={busy}
                  className="block w-full text-left border-b py-3 hover:bg-muted break-words"
                  onClick={() => open(x)}
                >
                  <strong>{x.title}</strong> · {x.active ? "Ativa" : "Inativa"}
                  <p className="text-xs font-mono">{"{{" + x.code + "}}"}</p>
                </button>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
