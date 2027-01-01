import type { Line, useFleet } from "@/lib/use-fleet";
import { useState } from "react";
import { Button } from "@/components/ui/button";

const input = "block w-full border rounded-lg p-2 bg-background text-sm";
const money = (n: number) =>
  (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
type State = ReturnType<typeof useFleet>;
export function Equipment({
  state: s,
  id,
  model,
  active,
  own = false,
}: {
  state: State;
  id: string;
  model: string;
  active: boolean;
  own?: boolean;
}) {
  const tech = s.tech(model);
  const stage = s.progress.data?.[id];
  return (
    <div className="flex gap-2 items-center flex-wrap text-xs mb-2">
      <strong className="rounded-md bg-muted px-2 py-1">
        {own ? (active ? "Chip do cliente" : "Linha do cliente inativa") : "Chip da CarBlock"}
      </strong>
      <span className={tech === "2G" ? "text-orange-600" : tech === "4G" ? "text-emerald-600" : ""}>
        {tech === "Revisar" ? "Tecnologia a conferir" : tech}
      </span>
      {stage === "Concluído" && "Migração concluída"}
      {active && tech === "2G" && s.progress.data && (
        <label>
          Migração para 4G{" "}
          <select
            className="border rounded-md p-1 bg-background"
            disabled={s.save.isPending}
            value={stage ?? "Pendente"}
            onChange={(e) => s.save.mutate({ op: "stage", id, stage: e.target.value })}
          >
            {["Pendente", "Comunicado", "Agendado", "Recusado"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

export function Fleet({
  state: s,
  active,
  monthly,
}: {
  state: State;
  active: boolean;
  monthly: number | undefined;
}) {
  const [edit, set] = useState<Line | null | undefined>();
  const [model, pick] = useState("");
  const data = s.data;
  if (!data)
    return <p>{s.isError ? "Linhas próprias indisponíveis." : "Consultando linhas próprias…"}</p>;
  const total = active ? data.lines.reduce((n, l) => n + l.platform, 0) : 0;
  return (
    <div className="rounded-xl border p-3 space-y-3 text-sm">
      <div className="flex gap-2 flex-wrap justify-between items-center">
        <strong>Linhas próprias · Somente plataforma</strong>
        {active && data.admin && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              set(null);
              pick("");
            }}
          >
            Adicionar chip do cliente
          </Button>
        )}
      </div>
      <p>Chip sem custo ou receita para a CarBlock. Mensalidade da plataforma · {money(total)}</p>
      {monthly != null && <p>Total mensal com linhas CarBlock · {money(total + monthly)}</p>}
      {s.catalog.isError && <p>Catálogo indisponível</p>}
      {data.lines.map((l) => (
        <div className="border-t pt-2" key={l.id}>
          <Equipment state={s} own active={active} id={l.id} model={l.model} />
          <strong>
            {l.phone} · {l.vehicle} · {l.plate}
          </strong>
          <p>
            {l.model} · IMEI {l.imei} · ICCID {l.iccid ?? "—"} · Plataforma {money(l.platform)}
          </p>
          {data.admin && (
            <div className="flex gap-2 mt-2">
              {active && (
                <Button
                  size="sm"
                  type="button"
                  variant="outline"
                  onClick={() => {
                    set(l);
                    pick(l.model);
                  }}
                >
                  Editar
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={s.save.isPending}
                onClick={() => {
                  if (window.confirm("Descartar a linha " + l.phone + " e preservar o histórico?"))
                    s.save.mutate({ op: "discard", id: l.id }, { onSuccess: () => set(undefined) });
                }}
              >
                Descartar
              </Button>
            </div>
          )}
        </div>
      ))}
      {active && data.admin && edit !== undefined && (
        <form
          key={edit?.id ?? "new"}
          className="grid sm:grid-cols-2 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const get = (k: string) => String(f.get(k)).trim();
            s.save.mutate(
              {
                op: "save",
                id: edit?.id ?? null,
                phone: get("phone").replace(/\D/g, ""),
                iccid: get("iccid") || null,
                plate: get("plate").toUpperCase(),
                vehicle: get("vehicle"),
                imei: get("imei"),
                model: model.trim(),
                platform: Math.round(Number(get("platform")) * 100),
              },
              { onSuccess: () => set(undefined) },
            );
          }}
        >
          {(
            [
              ["phone", "Linha com DDD"],
              ["iccid", "ICCID (opcional)"],
              ["vehicle", "Veículo"],
              ["plate", "Placa"],
              ["imei", "IMEI"],
            ] as const
          ).map(([k, label]) => (
            <label key={k}>
              {label}
              <input
                name={k}
                className={input}
                defaultValue={edit?.[k] ?? ""}
                required={k !== "iccid"}
                pattern={k === "imei" ? "[0-9]{14,17}" : k === "iccid" ? "[0-9]{15,22}" : undefined}
              />
            </label>
          ))}
          <label>
            Rastreador · {s.tech(model)}
            <input
              className={input}
              required
              list="models"
              value={model}
              onChange={(e) => pick(e.target.value)}
            />
          </label>
          <label>
            Plataforma por mês (R$)
            <input
              className={input}
              type="number"
              step=".01"
              required
              min="0"
              name="platform"
              defaultValue={(edit?.platform ?? 0) / 100}
            />
          </label>
          <div className="flex gap-2 items-end">
            <Button disabled={s.save.isPending}>Salvar linha</Button>
            <Button type="button" variant="outline" onClick={() => set(undefined)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      <datalist id="models">
        {s.catalog.data?.map((m) => (
          <option key={m.key} value={m.model} />
        ))}
      </datalist>
      <details>
        <summary className="cursor-pointer">Catálogo de rastreadores</summary>
        <div className="flex flex-wrap gap-2 my-2">
          {s.catalog.data?.map((m) => (
            <span key={m.key} className="bg-muted p-1 rounded">
              {m.model} · {m.tech}
            </span>
          ))}
        </div>
        {data.admin && (
          <form
            className="flex items-end flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              if (window.confirm("Aplicar esta classificação em todos os cadastros deste modelo?"))
                s.save.mutate({
                  op: "model",
                  model: String(f.get("model")),
                  tech: String(f.get("tech")),
                });
            }}
          >
            <label>
              Modelo
              <input name="model" className={input} required list="models" />
            </label>
            <label>
              Tecnologia
              <select name="tech" className={input}>
                <option>Revisar</option>
                <option>2G</option>
                <option>4G</option>
              </select>
            </label>
            <Button disabled={s.save.isPending}>Salvar classificação</Button>
          </form>
        )}
      </details>
    </div>
  );
}
