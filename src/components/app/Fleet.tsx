import type { Model, Line, useFleet } from "@/lib/use-fleet";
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
        {active && (data.admin || data.manage) && (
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
          {(data.admin || data.manage) && (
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
              {data.admin && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={s.save.isPending}
                  onClick={() => {
                    if (
                      window.confirm("Descartar a linha " + l.phone + " e preservar o histórico?")
                    )
                      s.save.mutate(
                        { op: "discard", id: l.id },
                        { onSuccess: () => set(undefined) },
                      );
                  }}
                >
                  Descartar
                </Button>
              )}
            </div>
          )}
        </div>
      ))}
      {active && (data.admin || data.manage) && edit !== undefined && (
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
      <Catalog state={s} admin={data.admin || !!data.models} />
    </div>
  );
}

function Catalog({ state: s, admin }: { state: State; admin: boolean }) {
  const [draft, setDraft] = useState<{ edit?: Model; parent: string } | null>(null);
  const models = s.catalog.data ?? [];
  const roots = models.filter((m) => !m.parent);
  const edit = draft?.edit;
  const variants = !!edit && models.some((m) => m.parent === edit.ref);
  const busy = s.save.isPending;
  return (
    <details className="border-t pt-3">
      <summary className="cursor-pointer font-semibold">
        Catálogo de rastreadores · {models.length}
      </summary>
      {admin && (
        <div className="flex flex-wrap gap-2 my-3">
          <Button type="button" size="sm" disabled={busy} onClick={() => setDraft({ parent: "" })}>
            Adicionar modelo
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || !roots.length}
            onClick={() => setDraft({ parent: "choose" })}
          >
            Criar variante
          </Button>
        </div>
      )}
      {admin && draft && (
        <form
          key={edit?.ref ?? draft.parent}
          className="rounded-xl bg-muted p-3 space-y-2 mb-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const model = String(f.get("model")).trim();
            const tech = String(f.get("tech"));
            if (
              edit &&
              !window.confirm(
                "Aplicar esta edição aos equipamentos vinculados a " + edit.model + "?",
              )
            )
              return;
            s.save.mutate(
              {
                op: edit ? "editModel" : "createModel",
                ref: edit?.ref ?? null,
                revision: edit?.revision ?? null,
                model,
                tech,
                parent: String(f.get("parent") ?? "") || null,
              },
              { onSuccess: () => setDraft(null) },
            );
          }}
        >
          <strong>
            {edit ? "Editar " + edit.model : draft.parent ? "Nova variante" : "Novo modelo"}
          </strong>
          {draft.parent && (
            <label className="block">
              Modelo principal
              <select
                required
                className={input}
                name="parent"
                defaultValue={draft.parent === "choose" ? "" : draft.parent}
              >
                <option value="">Selecione o modelo</option>
                {roots.map((m) => (
                  <option key={m.ref} value={m.ref}>
                    {m.model}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            {draft.parent ? "Nome completo da variante" : "Nome do modelo"}
            <input
              className={input}
              name="model"
              required
              maxLength={64}
              defaultValue={edit?.model}
              placeholder={draft.parent ? "Ex. J16 Ultra" : "Ex. J16"}
            />
          </label>
          <label className="block">
            Tecnologia
            <select className={input} required name="tech" defaultValue={edit?.tech ?? ""}>
              <option value="">Selecione</option>
              <option>2G</option>
              <option>4G</option>
              <option value="Revisar">A conferir</option>
            </select>
          </label>
          {variants && <p>As variantes mantêm suas próprias tecnologias.</p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              Salvar
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setDraft(null)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      <div className="max-h-80 overflow-auto divide-y">
        {roots
          .flatMap((root) => [root, ...models.filter((m) => m.parent === root.ref)])
          .map((m) => (
            <div key={m.ref} className="flex flex-wrap items-center gap-2 py-2">
              <span className="mr-auto">
                {m.parent && "↳ "}
                {m.model} · <b>{m.tech}</b>
              </span>
              {admin && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => setDraft({ edit: m, parent: m.parent ?? "" })}
                >
                  Editar
                </Button>
              )}
            </div>
          ))}
      </div>
    </details>
  );
}
