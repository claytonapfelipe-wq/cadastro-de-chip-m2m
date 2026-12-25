import { agoraDataHora } from "@/lib/datetime";

// O formulário trabalha com minutos. Arredondar para cima garante pelo menos 5 minutos.
export function lembreteDeTeste(now = Date.now()) {
  const target = new Date((Math.ceil(now / 60_000) + 5) * 60_000);
  const { data, hora } = agoraDataHora(target);
  return {
    title: "Teste de notificação da agenda",
    detail: "",
    due_date: data.split("/").reverse().join("-"),
    repeat: "uma_vez" as const,
    weekday: "1",
    month_day: "1",
    remind_time: hora.slice(0, 5),
    reminder_interval_minutes: "60",
    reminder_limit: "1",
  };
}
