import { saveFeedback } from "@/lib/save-feedback";
/**
 * Aba Personalização: a marca do sistema trocada pela tela.
 *
 * Nome, cores, logo, fundo do login e favicon. Ao salvar, o sistema inteiro
 * muda de cor na hora — não precisa recarregar nem publicar de novo.
 *
 * Três cuidados que fazem diferença no uso:
 *
 * 1. A imagem sobe direto para o bucket `marca` com a sessão do próprio
 *    administrador. As regras de acesso do bucket só deixam administrador
 *    escrever, então ninguém sobe arquivo por fora.
 *
 * 2. Cada imagem é conferida no navegador antes de subir (tipo e tamanho).
 *    Recusar aqui evita uma viagem à toa e uma mensagem seca do servidor.
 *
 * 3. A pré-visualização mostra o menu e os botões com a cor escolhida antes
 *    de salvar, para a escolha não ser no escuro.
 */
import { useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, ImagePlus, Loader2, Palette, RotateCcw, Save, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { saveMarcaFn } from "@/lib/api/settings.functions";
import {
  aplicarCores,
  aplicarFavicon,
  CORES_SUGERIDAS,
  contraste,
  lerCor,
  MARCA_PADRAO,
  normMarca,
  textoEmCima,
  variaveisDaMarca,
  type Marca,
} from "@/lib/marca";
import { useMarca } from "@/lib/use-marca";

/** Tipos de imagem aceitos e o limite do bucket. */
const TIPOS = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];
const LIMITE_MB = 8;

type Campo = "logo_interno" | "logo_login" | "fundo_login" | "favicon";

const CAMPO_INFO: Record<Campo, { titulo: string; medida: string; dica: string }> = {
  logo_interno: {
    titulo: "Logo da área interna",
    medida: "500 × 120 px · horizontal",
    dica: "Aparece no menu, no lugar do símbolo CB. Sem ela, o sistema usa o símbolo atual.",
  },
  logo_login: {
    titulo: "Logo da tela de entrada",
    medida: "600 × 240 px · horizontal",
    dica: "A marca que a equipe vê antes de entrar no sistema.",
  },
  fundo_login: {
    titulo: "Fundo da tela de entrada",
    medida: "1920 × 1080 px · 16:9",
    dica: "Imagem de fundo do login. Use uma foto escura: o texto em branco fica em cima dela.",
  },
  favicon: {
    titulo: "Ícone da aba e do app",
    medida: "512 × 512 px · quadrado",
    dica: "O ícone que aparece na aba do navegador e no celular quando o app é instalado.",
  },
};

export function AbaPersonalizacao() {
  const { marca: salva, recarregar } = useMarca();
  const [rascunho, setRascunho] = useState<Marca>(salva);
  const [enviando, setEnviando] = useState<Campo | null>(null);
  const [sujo, setSujo] = useState(false);
  const salvar = useServerFn(saveMarcaFn);

  // A prévia usa as mesmas variáveis que a tela de verdade: se aqui ficar
  // ilegível, lá também fica.
  const previa = useMemo(() => variaveisDaMarca(rascunho), [rascunho]);

  function mudar<K extends keyof Marca>(campo: K, valor: Marca[K]) {
    setRascunho((r) => ({ ...r, [campo]: valor }));
    setSujo(true);
  }

  const m = useMutation({
    mutationFn: (v: Marca) => salvar({ data: v }),
    onSuccess: () => {
      saveFeedback.success("Personalização salva. O sistema já está com a nova cara.");
      setSujo(false);
      recarregar();
    },
    onError: (e: Error) => saveFeedback.error(e),
  });

  async function enviar(campo: Campo, arquivo: File) {
    if (!TIPOS.includes(arquivo.type)) {
      toast.error("Use uma imagem PNG, JPG, WEBP ou SVG.");
      return;
    }
    if (arquivo.size > LIMITE_MB * 1024 * 1024) {
      toast.error(
        `A imagem tem ${(arquivo.size / 1048576).toFixed(1)} MB. O limite é ${LIMITE_MB} MB.`,
      );
      return;
    }
    setEnviando(campo);
    try {
      const ext = arquivo.name.split(".").pop()?.toLowerCase() || "png";
      const caminho = `${campo}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("marca").upload(caminho, arquivo, {
        cacheControl: "3600",
        upsert: true,
        contentType: arquivo.type,
      });
      if (error) throw new Error(error.message);
      const { data } = supabase.storage.from("marca").getPublicUrl(caminho);
      mudar(campo, data.publicUrl);
      toast.success("Imagem enviada. Clique em Salvar para aplicar.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar a imagem.");
    } finally {
      setEnviando(null);
    }
  }

  function restaurarPadrao() {
    setRascunho({
      ...MARCA_PADRAO,
      nome_fantasia: salva.nome_fantasia,
      subtitulo: salva.subtitulo,
    });
    setSujo(true);
    toast.info("Cores voltaram ao padrão. Clique em Salvar para aplicar.");
  }

  /** Mostra as cores na hora de escolher, sem esperar salvar. */
  function preVer() {
    aplicarCores(rascunho);
    aplicarFavicon(rascunho);
  }

  const corTexto = textoEmCima(lerCor(rascunho.cor_primaria) ?? lerCor("#161622")!);

  return (
    <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
      {/* ---------------------------- Coluna esquerda ---------------------- */}
      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Palette className="h-4 w-4" /> Nome e cores
            </CardTitle>
            <CardDescription>Como o sistema se chama e com que cor ele aparece.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="nome">Nome fantasia</Label>
              <Input
                id="nome"
                value={rascunho.nome_fantasia}
                maxLength={60}
                onChange={(e) => mudar("nome_fantasia", e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                Aparece no menu e no título das abas do navegador.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sub">Subtítulo</Label>
              <Input
                id="sub"
                value={rascunho.subtitulo}
                maxLength={60}
                onChange={(e) => mudar("subtitulo", e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>Cor dos botões e dos destaques</Label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  aria-label="Escolher a cor dos botões"
                  value={rascunho.cor_primaria}
                  onChange={(e) => {
                    mudar("cor_primaria", e.target.value.toUpperCase());
                    preVer();
                  }}
                  className="h-9 w-12 cursor-pointer rounded border border-input bg-background"
                />
                <Input
                  aria-label="Código da cor dos botões"
                  value={rascunho.cor_primaria}
                  onChange={(e) => {
                    const v = e.target.value.toUpperCase();
                    mudar("cor_primaria", v);
                    if (/^#[0-9A-F]{6}$/.test(v)) preVer();
                  }}
                  className="w-28 font-mono text-xs"
                />
                <span className="text-[11px] text-muted-foreground">
                  O texto dos botões fica {corTexto === "#FFFFFF" ? "branco" : "escuro"} sozinho,
                  para não perder a leitura.
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {CORES_SUGERIDAS.map((c) => (
                  <button
                    key={c.valor}
                    type="button"
                    title={c.nome}
                    aria-label={`Usar a cor ${c.nome}`}
                    onClick={() => {
                      mudar("cor_primaria", c.valor);
                      preVer();
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-full border border-black/10 transition-transform hover:scale-110"
                    style={{ background: c.valor }}
                  >
                    {rascunho.cor_primaria === c.valor && (
                      <Check
                        className="h-3.5 w-3.5"
                        style={{ color: textoEmCima(lerCor(c.valor)!) }}
                      />
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Cor do menu lateral</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Escolher a cor do menu"
                  value={rascunho.cor_menu}
                  onChange={(e) => {
                    mudar("cor_menu", e.target.value.toUpperCase());
                    preVer();
                  }}
                  className="h-9 w-12 cursor-pointer rounded border border-input bg-background"
                />
                <Input
                  aria-label="Código da cor do menu"
                  value={rascunho.cor_menu}
                  onChange={(e) => {
                    const v = e.target.value.toUpperCase();
                    mudar("cor_menu", v);
                    if (/^#[0-9A-F]{6}$/.test(v)) preVer();
                  }}
                  className="w-28 font-mono text-xs"
                />
              </div>
              <p className="text-[11px] text-muted-foreground">
                No tema escuro o menu escurece sozinho: uma cor clara aqui viraria uma barra branca
                ofuscante à noite.
              </p>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                onClick={() => m.mutate(rascunho)}
                disabled={m.isPending || !sujo}
                className="gap-2"
              >
                {m.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {m.isPending ? "Salvando…" : "Salvar personalização"}
              </Button>
              <Button variant="outline" className="gap-2" onClick={restaurarPadrao}>
                <RotateCcw className="h-4 w-4" /> Voltar às cores padrão
              </Button>
              {sujo && (
                <span className="self-center text-[11px] text-amber-600">
                  Há mudanças não salvas
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <ImagePlus className="h-4 w-4" /> Imagens da identidade
            </CardTitle>
            <CardDescription>
              PNG, JPG, WEBP ou SVG até {LIMITE_MB} MB. A imagem sobe na hora; clique em Salvar para
              aplicar.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {(Object.keys(CAMPO_INFO) as Campo[]).map((campo) => (
              <CampoImagem
                key={campo}
                campo={campo}
                valor={rascunho[campo]}
                enviando={enviando === campo}
                onEscolher={(f) => void enviar(campo, f)}
                onRemover={() => mudar(campo, null)}
              />
            ))}
          </CardContent>
        </Card>
      </div>

      {/* ---------------------------- Coluna direita ----------------------- */}
      <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Pré-visualização</CardTitle>
            <CardDescription>É exatamente assim que a equipe vai ver.</CardDescription>
          </CardHeader>
          <CardContent>
            {/* Menu + conteúdo, desenhados com as variáveis da prévia */}
            <div
              className="overflow-hidden rounded-lg border"
              style={{ ["--p" as string]: previa.claro["--primary"] }}
            >
              <div
                className="flex items-center gap-2 px-3 py-2.5"
                style={{ background: previa.claro["--sidebar"] }}
              >
                <div className="flex h-6 w-6 items-center justify-center rounded bg-white/20 text-[9px] font-bold text-white">
                  {rascunho.nome_fantasia.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-bold text-white">
                    {rascunho.nome_fantasia}
                  </div>
                  <div className="truncate text-[8px] uppercase tracking-wide text-white/60">
                    {rascunho.subtitulo}
                  </div>
                </div>
              </div>
              <div className="flex">
                <div
                  className="w-24 shrink-0 space-y-1 p-2"
                  style={{ background: previa.claro["--sidebar"] }}
                >
                  <div
                    className="rounded px-2 py-1 text-[9px] font-semibold"
                    style={{ background: "#fff", color: previa.claro["--sidebar"] }}
                  >
                    Visão geral
                  </div>
                  {["Chips M2M", "Estoque", "Clientes"].map((t) => (
                    <div key={t} className="px-2 py-1 text-[9px] text-white/70">
                      {t}
                    </div>
                  ))}
                </div>
                <div className="flex-1 space-y-2 bg-[#F4F6FB] p-2.5">
                  <div className="text-[10px] font-bold text-[#101A38]">Chips M2M</div>
                  <div className="flex gap-1.5">
                    <div
                      className="rounded px-2 py-1 text-[9px] font-semibold"
                      style={{
                        background: previa.claro["--primary"],
                        color: previa.claro["--primary-foreground"],
                      }}
                    >
                      + Novo chip
                    </div>
                    <div className="rounded border border-[#DDE2EE] bg-white px-2 py-1 text-[9px] font-semibold text-[#16224A]">
                      Exportar
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <span className="rounded-full bg-[#E3FCEF] px-1.5 py-0.5 text-[8px] font-semibold text-[#00875A]">
                      ATIVO
                    </span>
                    <span className="rounded-full bg-[#FFF0DF] px-1.5 py-0.5 text-[8px] font-semibold text-[#9A4A00]">
                      ABAIXO
                    </span>
                  </div>
                  <div className="space-y-1 rounded border border-[#E6E9F2] bg-white p-1.5">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="flex items-center gap-1">
                        <div
                          className="h-1.5 flex-1 rounded-full"
                          style={{ background: `${previa.claro["--primary"]}22` }}
                        />
                        <div className="h-1.5 w-6 rounded-full bg-[#E6E9F2]" />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Contraste: o teste que impede botão ilegível */}
            <div className="mt-3 rounded-md border bg-muted/40 p-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted-foreground">Leitura do botão</span>
                <span
                  className={
                    contraste(
                      lerCor(rascunho.cor_primaria)!,
                      lerCor(textoEmCima(lerCor(rascunho.cor_primaria)!))!,
                    ) >= 4.5
                      ? "font-semibold text-emerald-600"
                      : "font-semibold text-amber-600"
                  }
                >
                  {contraste(
                    lerCor(rascunho.cor_primaria)!,
                    lerCor(textoEmCima(lerCor(rascunho.cor_primaria)!))!,
                  ).toFixed(1)}
                  :1
                </span>
              </div>
              <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                Acima de 4,5 é confortável para ler. Abaixo de 3 fica difícil — o sistema troca a
                cor do texto sozinho, mas vale escolher uma cor mais escura ou mais clara.
              </p>
            </div>

            <Button
              variant="outline"
              className="mt-3 w-full gap-2"
              onClick={() => {
                aplicarCores(rascunho);
                aplicarFavicon(rascunho);
                toast.success("Cores aplicadas nesta tela. Salve para valer para todos.");
              }}
            >
              <Palette className="h-4 w-4" /> Ver na tela agora
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function CampoImagem({
  campo,
  valor,
  enviando,
  onEscolher,
  onRemover,
}: {
  campo: Campo;
  valor: string | null;
  enviando: boolean;
  onEscolher: (f: File) => void;
  onRemover: () => void;
}) {
  const info = CAMPO_INFO[campo];
  const ref = useRef<HTMLInputElement>(null);

  return (
    <div className="rounded-lg border p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium leading-tight">{info.titulo}</p>
          <p className="text-[11px] text-muted-foreground">{info.medida}</p>
          <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{info.dica}</p>
        </div>
        {valor ? (
          <div className="shrink-0 overflow-hidden rounded border bg-white p-1">
            <img
              src={valor}
              alt={info.titulo}
              className={
                campo === "favicon"
                  ? "h-10 w-10 object-contain"
                  : campo === "fundo_login"
                    ? "h-10 w-16 object-cover"
                    : "h-10 w-24 object-contain"
              }
            />
          </div>
        ) : (
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-dashed text-muted-foreground">
            <ImagePlus className="h-4 w-4" />
          </div>
        )}
      </div>

      <input
        ref={ref}
        type="file"
        accept={TIPOS.join(",")}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onEscolher(f);
          e.target.value = "";
        }}
      />
      <div className="mt-2 flex gap-2">
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          disabled={enviando}
          onClick={() => ref.current?.click()}
        >
          {enviando ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Upload className="h-3.5 w-3.5" />
          )}
          {enviando ? "Enviando…" : valor ? "Trocar" : "Escolher arquivo"}
        </Button>
        {valor && (
          <Button
            size="sm"
            variant="ghost"
            className="gap-1.5 text-destructive"
            onClick={onRemover}
          >
            <Trash2 className="h-3.5 w-3.5" /> Remover
          </Button>
        )}
      </div>
    </div>
  );
}

/** Exportado para o teste conseguir montar a aba sem a marca do banco. */
export { normMarca };
