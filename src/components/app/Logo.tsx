/**
 * Marca da CarBlock usada no cabeçalho e no menu.
 * Usa o símbolo da logo (`/carblock-simbolo.png`): em 36px o nome
dentro da peça quadrada ficaria ilegível, e o nome aparece ao lado.
 */
export function Logo({ inverted = false }: { inverted?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <img
        src="/carblock-simbolo.png"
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
