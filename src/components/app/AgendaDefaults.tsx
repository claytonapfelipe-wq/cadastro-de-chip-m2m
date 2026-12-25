import { saveFeedback } from "@/lib/save-feedback";
import { syncReminders } from "@/lib/reminder-sync";
import { useState, useEffect, useRef } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const schema = z.object({
  remind_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  reminder_interval_minutes: z
    .string()
    .regex(/^\d+$/)
    .refine((v) => +v >= 15 && +v <= 1440),
  reminder_limit: z
    .string()
    .regex(/^\d+$/)
    .refine((v) => +v >= 1 && +v <= 20),
});
const initial = { remind_time: "09:00", reminder_interval_minutes: "60", reminder_limit: "3" };
const key = (id: string) => "carblock:agenda:v1:" + id;

export function readDefaults(id: string) {
  try {
    return schema.parse(JSON.parse(localStorage.getItem(key(id)) ?? "null"));
  } catch {
    return initial;
  }
}

export function AgendaDefaults({
  id,
  onCreate,
}: {
  id: string;
  onCreate?: (defaults: typeof initial) => void;
}) {
  const [values, setValues] = useState(() => readDefaults(id));
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(false);
  const dirty = useRef(false);
  const [push, setPush] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const remote = await syncReminders(id);
      if (!active || !remote) return;
      setPush(remote.push);
      const saved = schema.safeParse(remote.defaults);
      if (saved.success && !dirty.current) {
        setValues(saved.data);
        try {
          localStorage.setItem(key(id), JSON.stringify(saved.data));
        } catch {
          setMessage("Não foi possível atualizar este navegador.");
        }
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, [id]);
  return (
    <details className="rounded-xl border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Preferências de novos lembretes</summary>
      <p className="my-3 text-muted-foreground">
        {push === null ? "Preferências neste navegador." : "Preferências da sua conta."}
        Salvar define os valores padrão. Para agendar um aviso, crie um lembrete com título e data.
      </p>
      {push !== null && (
        <label className="mb-4 flex items-start gap-2">
          <input
            type="checkbox"
            disabled={saving}
            checked={push}
            onChange={async (e) => {
              setSaving(true);
              const result = await syncReminders(id, { push: e.target.checked });
              if (result) {
                setPush(result.push);
                saveFeedback.success("Preferência de notificações salva.");
              } else saveFeedback.error();
              setMessage(
                result ? "Preferência de notificações salva." : "Falha ao salvar. Tente novamente.",
              );
              setSaving(false);
            }}
          />
          Receber lembretes da agenda e da equipe nos aparelhos autorizados, mesmo com o app
          fechado. Requer agendador ativo.
        </label>
      )}
      <form
        className="grid gap-3 sm:grid-cols-3"
        onSubmit={async (event) => {
          event.preventDefault();
          setSaved(false);
          const result = schema.safeParse(values);
          if (!result.success) {
            saveFeedback.warning("Revise o horário, o intervalo e o limite.");
            return setMessage("Revise o horário, o intervalo e o limite.");
          }
          try {
            localStorage.setItem(key(id), JSON.stringify(result.data));
            setSaving(true);
            setMessage("Salvando preferências…");
            const remote = await syncReminders(id, { defaults: result.data });
            const confirmed = schema.safeParse(remote?.defaults);
            if (
              remote &&
              (!confirmed.success ||
                Object.entries(result.data).some(
                  ([k, v]) => confirmed.data[k as keyof typeof initial] !== v,
                ))
            ) {
              saveFeedback.error();
              setMessage(
                "O servidor não confirmou os valores. Confira os campos e tente novamente.",
              );
              return;
            }
            if (remote) saveFeedback.success("Preferências salvas na conta.");
            else
              saveFeedback.warning("Salvo apenas neste navegador. A conta não foi sincronizada.");
            setSaved(true);
            if (remote) {
              dirty.current = false;
              setPush(remote.push);
            }
            setMessage(
              remote
                ? "Preferências salvas na conta."
                : "Salvo apenas neste navegador. Sincronização indisponível.",
            );
          } catch {
            saveFeedback.error();
            setMessage("Não foi possível salvar. Verifique o armazenamento do navegador.");
          } finally {
            setSaving(false);
          }
        }}
      >
        {(
          [
            ["remind_time", "Horário de São Paulo", undefined, undefined],
            ["reminder_interval_minutes", "Intervalo em minutos (15 a 1440)", 15, 1440],
            ["reminder_limit", "Limite de avisos (1 a 20)", 1, 20],
          ] as const
        ).map(([name, label, min, max]) => (
          <label key={name} className="grid content-between gap-1 font-medium">
            {label}
            <Input
              disabled={saving}
              type={min ? "number" : "time"}
              min={min}
              max={max}
              required
              value={values[name]}
              onChange={(e) => {
                setSaved(false);
                dirty.current = true;
                setMessage("");
                setValues({ ...values, [name]: e.target.value });
              }}
            />
          </label>
        ))}
        <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
          <Button disabled={saving} type="submit">
            Salvar preferências
          </Button>
          {saved && onCreate && (
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => onCreate(values)}
            >
              Criar lembrete com essas preferências
            </Button>
          )}
          <span role="status">{message}</span>
        </div>
      </form>
    </details>
  );
}
