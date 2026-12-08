/**
 * Marca da CarBlock usada no cabeçalho e no menu.
 * A imagem é a logo oficial da empresa (`/carblock-logo.png`, em public/).
 */
export function Logo({ inverted = false }: { inverted?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <img
        src="/carblock-logo.png"
        alt=""
        width={36}
        height={36}
        className="h-9 w-9 shrink-0 rounded-lg shadow-sm"
      />
      <div className="leading-tight">
        <div
          className={`text-sm font-extrabold tracking-tight ${inverted ? "text-sidebar-foreground" : "text-foreground"}`}
        >
          Carblock Rastreadores
        </div>
        <div
          className={`text-[11px] font-medium uppercase tracking-wider ${inverted ? "text-sidebar-foreground/70" : "text-muted-foreground"}`}
        >
          Cadastro de Chips M2M
        </div>
      </div>
    </div>
  );
}
