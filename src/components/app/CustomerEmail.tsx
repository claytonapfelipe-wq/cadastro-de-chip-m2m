import { Copy } from "lucide-react";
import { toast } from "sonner";

export function CustomerEmail({
  email,
  buttonOnly = false,
}: {
  buttonOnly?: boolean;
  email?: string | null | undefined;
}) {
  const address = email?.trim();
  if (!address) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-2 text-xs whitespace-normal">
      {!buttonOnly && (
        <span className="select-all [overflow-wrap:anywhere]">
          E-mail · <span>{address}</span>
        </span>
      )}
      <button
        type="button"
        className="inline-flex min-h-7 items-center gap-1 rounded-md border bg-background px-2 font-medium text-primary hover:bg-muted"
        aria-label={`Copiar e-mail ${address}`}
        onClick={async (event) => {
          event.stopPropagation();
          try {
            await navigator.clipboard.writeText(address);
            toast.success("E-mail copiado");
          } catch {
            toast.error("O navegador bloqueou a cópia. Selecione o e-mail e copie manualmente.");
          }
        }}
      >
        <Copy className="size-3.5" aria-hidden="true" />
        Copiar e-mail
      </button>
    </div>
  );
}
