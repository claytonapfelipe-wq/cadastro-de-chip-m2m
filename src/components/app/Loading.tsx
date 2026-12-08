import { Loader2 } from "lucide-react";

/**
 * Indicador de carregamento do sistema.
 *
 * Existe porque a maior parte das telas demora o tempo de ir ao servidor e
 * voltar: sem sinal nenhum, parece que o sistema travou.
 */
export function Spinner({ label = "Carregando…" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center justify-center gap-3 py-16">
      <Loader2 aria-hidden="true" className="h-6 w-6 animate-spin text-primary" />
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
  );
}

/** Barra fina no topo, para trocas de página em que o conteúdo ainda está na tela. */
export function RouteProgress({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div
      role="status"
      aria-label="Carregando a página"
      className="fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden bg-primary/20"
    >
      <div className="h-full w-1/3 animate-[loadingbar_1.1s_ease-in-out_infinite] rounded-full bg-primary" />
    </div>
  );
}
