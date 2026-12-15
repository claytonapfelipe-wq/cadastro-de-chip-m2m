/**
 * Marca pronta para usar na tela.
 *
 * Três cuidados que evitam os problemas clássicos deste tipo de tela:
 *
 * 1. Só usa a marca do HTML como "já tenho o dado" quando ela realmente veio.
 *    O `loader` do servidor não chega ao HTML deste projeto, então na prática
 *    ela vem vazia — e usar `initialData` com o padrão faria a consulta ser
 *    considerada fresca e nunca acontecer, deixando a tela presa na cor
 *    padrão para sempre.
 *
 * 2. Guarda a marca no navegador depois de aplicar. Na visita seguinte o
 *    `<head>` escreve a cor antes de pintar, e a tela não pisca.
 *
 * 3. Relê quando a tela volta ao foco, para o colaborador ver a mudança que o
 *    administrador acabou de salvar, sem recarregar a página.
 */

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  aplicarCores,
  aplicarFavicon,
  buscarMarca,
  guardarCache,
  normMarca,
  MARCA_PADRAO,
  type Marca,
} from "@/lib/marca";

/** Marca que veio no HTML, se veio. */
export function marcaDoHtml(): Marca | null {
  if (typeof window === "undefined") return null;
  const bruta = (window as unknown as { __CARBLOCK_MARCA__?: Partial<Marca> }).__CARBLOCK_MARCA__;
  if (!bruta) return null;
  // `null` explícito também é "não veio".
  return normMarca(bruta);
}

export function useMarca() {
  const qc = useQueryClient();
  // Só entra como dado pronto quando existe de verdade.
  const doHtml = marcaDoHtml();
  const [aplicada, setAplicada] = useState<Marca>(doHtml ?? MARCA_PADRAO);

  const q = useQuery({
    queryKey: ["marca"],
    queryFn: buscarMarca,
    staleTime: 60_000,
    // Sem `initialData` fixo: sem isto a consulta nunca acontece quando o
    // HTML não traz a marca, e a tela fica na cor padrão.
    ...(doHtml ? { initialData: doHtml, refetchOnMount: false as const } : {}),
    refetchOnWindowFocus: true,
  });

  const marca = q.data ?? MARCA_PADRAO;

  useEffect(() => {
    if (marca !== aplicada) setAplicada(marca);
    aplicarCores(marca);
    aplicarFavicon(marca);
    // Guarda para a próxima visita abrir na cor certa, sem piscar.
    guardarCache(marca);
  }, [marca, aplicada]);

  return {
    marca: aplicada,
    /** Chame depois de salvar, para a tela toda mudar na hora. */
    recarregar: () => qc.invalidateQueries({ queryKey: ["marca"] }),
  };
}
