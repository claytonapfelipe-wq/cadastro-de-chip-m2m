/**
 * Marca da CarBlock usada no cabeçalho e no menu.
 * Usa o símbolo da logo (`/carblock-simbolo.png`): em 36px o nome
 * dentro da peça quadrada ficaria ilegível, e o nome aparece ao lado.
 *
 * `object-contain` é obrigatório: o arquivo do símbolo tem o emblema mais
 * largo que alto (1,66:1). Sem ele o navegador esticava a arte para caber
 * num quadrado de 36x36, e o emblema aparecia achatado e com as bordas
 * cortadas dentro da peça azul.
 *
 * O bloco de texto precisa de `min-w-0`: sem isso o flex não deixa o texto
 * encolher e as duas linhas da marca batiam na borda do menu de 256px,
 * sendo cortadas no meio da palavra ("Carblock Rastreadore").
 */
export function Logo({
  inverted = false,
  compacto = false,
}: {
  inverted?: boolean;
  /** Só o símbolo: é o que cabe no menu recolhido. */
  compacto?: boolean;
}) {
  if (compacto) {
    return (
      <img
        src="/carblock-simbolo.png"
        alt="CarBlock Rastreadores"
        width={36}
        height={36}
        title="Carblock Rastreadores"
        className="h-9 w-9 shrink-0 object-contain"
      />
    );
  }
  return (
    <div className="flex items-center gap-2.5">
      <img
        src="/carblock-simbolo.png"
        alt=""
        width={36}
        height={36}
        className="h-9 w-9 shrink-0 object-contain"
      />
      <div className="min-w-0 leading-tight">
        <div
          className={`truncate text-[13px] font-extrabold tracking-tight ${inverted ? "text-sidebar-foreground" : "text-foreground"}`}
        >
          Carblock Rastreadores
        </div>
        <div
          className={`truncate text-[10px] font-medium uppercase tracking-wide ${inverted ? "text-sidebar-foreground/70" : "text-muted-foreground"}`}
        >
          Cadastro de Chips M2M
        </div>
      </div>
    </div>
  );
}
