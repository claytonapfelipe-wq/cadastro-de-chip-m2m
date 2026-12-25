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

export function AgendaDefaults({ id }: { id: string }) {
  const [values, setValues] = useState(() => readDefaults(id));
  const [message, setMessage] = useState("");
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
        {push === null ? "Preferências neste navegador." : "Preferências da sua conta."} Os
        lembretes existentes continuam iguais.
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
              if (result) setPush(result.push);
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
          const result = schema.safeParse(values);
          if (!result.success) return setMessage("Revise o horário, o intervalo e o limite.");
          try {
            localStorage.setItem(key(id), JSON.stringify(result.data));
            setSaving(true);
            const remote = await syncReminders(id, { defaults: result.data });
            if (remote) {
              dirty.current = false;
              setPush(remote.push);
            }
            setMessage(
              remote
                ? "Preferências salvas na conta."
                : "Salvo apenas neste navegador. Sincronização indisponível.",
            );
            setSaving(false);
          } catch {
            setMessage("Não foi possível salvar. Verifique o armazenamento do navegador.");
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
          <span role="status">{message}</span>
        </div>
      </form>
    </details>
  );
}
