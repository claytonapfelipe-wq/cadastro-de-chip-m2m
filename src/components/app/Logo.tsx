/**
 * Marca da CarBlock usada no cabeçalho e no menu.
 *
 * O nome e a imagem vêm de `app_settings.marca` (o que o administrador
 * escolheu em Configurações › Personalização). Sem imagem escolhida, usa o
 * símbolo que já existe em `public/`.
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
import { MARCA_PADRAO } from "@/lib/marca";
import { useMarca } from "@/lib/use-marca";
import { cn } from "@/lib/utils";

export function Logo({
  inverted = false,
  compacto = false,
}: {
  inverted?: boolean;
  /** Só o símbolo: é o que cabe no menu recolhido. */
  compacto?: boolean;
}) {
  const { marca } = useMarca();
  const nome = marca.nome_fantasia || MARCA_PADRAO.nome_fantasia;
  const sub = marca.subtitulo || MARCA_PADRAO.subtitulo;
  const arte = marca.logo_interno ?? "/carblock-simbolo.png";

  if (compacto) {
    return (
      <img
        src={arte}
        alt={nome}
        width={36}
        height={36}
        title={nome}
        className="h-9 w-9 shrink-0 object-contain"
      />
    );
  }
  return (
    <div className="flex items-center gap-2.5">
      <img src={arte} alt="" width={36} height={36} className="h-9 w-9 shrink-0 object-contain" />
      <div className="min-w-0 leading-tight">
        <div
          className={cn(
            "truncate text-[13px] font-extrabold tracking-tight",
            inverted ? "text-sidebar-foreground" : "text-foreground",
          )}
        >
          {nome}
        </div>
        <div
          className={cn(
            "truncate text-[10px] font-medium uppercase tracking-wide",
            inverted ? "text-sidebar-foreground/70" : "text-muted-foreground",
          )}
        >
          {sub}
        </div>
      </div>
    </div>
  );
}
