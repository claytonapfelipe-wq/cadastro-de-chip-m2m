import type { MonthlyReport } from "@/lib/reseller-report-types";
import { formatLocalDate } from "@/lib/chip-rules";
import { formatBRL } from "@/lib/reseller-calculator";

/**
 * Relatório mensal do revendedor (15/12/2026)
 *
 * É a "ordem de serviço" do mês fechado: o que foi cobrado, quantos veículos,
 * quantos chips por situação, o que foi cancelado e o detalhe linha por linha
 * com ICCID, IMEI e placa. O cliente confere e o financeiro cobra pelo mesmo
 * documento, então os dois saem do mesmo objeto — o do banco.
 */

const dataBR = (v: unknown) => {
  if (!v) return "";
  try {
    return formatLocalDate(String(v).slice(0, 10));
  } catch {
    return String(v);
  }
};

export function reportOrigin(r: MonthlyReport) {
  const label = r.origem === "fechado" ? "Fechamento arquivado"
    : r.origem === "legado" ? "Fatura antiga · detalhes reconstruídos com dados atuais"
    : "Prévia · sem fatura emitida";
  return r.vencimento ? label + " · Vencimento " + dataBR(r.vencimento) : label;
}

// CHIP_LABELS é plural ("Ativos") porque serve de aba na lista; no relatório
// a linha é uma só, então o singular é escrito aqui.
const SITUACAO: Record<string, string> = {
  aguardando_ativacao: "Aguardando ativação",
  ativo: "Ativo",
  em_cancelamento: "Em cancelamento",
  cancelado: "Cancelado",
  reativacao_solicitada: "Reativação solicitada",
  inativo: "Inativo",
  descartado: "Descartado",
};
const situacao = (s: string) => SITUACAO[s] ?? s ?? "";

const nomeArquivo = (r: MonthlyReport, ext: string) =>
  `Relatorio-${r.competencia}-${(r.revendedor.nome || "revendedor")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40)}.${ext}`;

/** Linhas da aba principal, no formato planilha. */
function gradeRelatorio(r: MonthlyReport): (string | number)[][] {
  const os = r.ordem_servico;
  const g: (string | number)[][] = [];

  g.push(["CarBlock Rastreadores"]);
  g.push(["Relatório mensal de serviços"]);
  g.push([]);
  g.push(["Cliente", r.revendedor.nome]);
  if (r.revendedor.razao_social) g.push(["Razão social", r.revendedor.razao_social]);
  g.push(["CPF/CNPJ", r.revendedor.documento ?? ""]);
  if (r.revendedor.telefone) g.push(["Telefone", r.revendedor.telefone]);
  if (r.revendedor.email) g.push(["E-mail", r.revendedor.email]);
  g.push(["Competência", r.competencia]);
  g.push(["Documento", reportOrigin(r)]);
  g.push(["Período", `${dataBR(r.periodo.de)} a ${dataBR(r.periodo.ate)}`]);
  g.push(["Emitido em", new Date(r.emissao.data).toLocaleString("pt-BR")]);
  g.push([]);

  // --- resumo de linhas
  const s = r.resumo_linhas;
  g.push(["SITUAÇÃO DAS LINHAS"]);
  g.push(["Total", s.total ?? 0]);
  g.push(["Ativas", s.ativas ?? 0]);
  g.push(["Aguardando ativação", s.aguardando ?? 0]);
  g.push(["Em cancelamento", s.em_cancelamento ?? 0]);
  g.push(["Canceladas", s.canceladas ?? 0]);
  g.push(["Pedido de reativação", s.reativacao ?? 0]);
  g.push(["Inativas", s.inativas ?? 0]);
  g.push(["Descartadas", s.descartadas ?? 0]);
  g.push([]);

  // --- ordem de serviço
  g.push(["ORDEM DE SERVIÇO"]);
  g.push(["Item", "Quantidade", "Valor unitário", "Total"]);
  const item = (titulo: string, qtd: number, unit: number, total: number) =>
    g.push([titulo, qtd, unit ? formatBRL(unit) : "", formatBRL(total)]);

  const veic = os.itens.find((i) => i.tipo === "veiculos");
  if (veic) {
    if (veic.modo_preco === "unitario") {
      // valor único por placa: uma linha só, com o unitário real
      g.push([
        "Veículos",
        veic.quantidade ?? 0,
        formatBRL(veic.valor_unitario_placa_cents ?? 0),
        formatBRL(veic.total_cents),
      ]);
    } else {
      // cada faixa tem valor próprio, então não existe um unitário único
      g.push(["Veículos", veic.quantidade ?? 0, "por faixa", formatBRL(veic.total_cents)]);
      for (const f of veic.faixas ?? []) {
        g.push([`   faixa ${f.faixa}`, f.quantidade, formatBRL(f.unit_cents), formatBRL(f.total_cents)]);
      }
    }
    if (veic.minimo_aplicado) {
      g.push([
        `   mínimo aplicado`,
        "",
        "",
        formatBRL(veic.minimo_cents ?? 0),
      ]);
    }
  }
  for (const it of os.itens) {
    if (it.tipo === "veiculos") continue;
    if (it.tipo === "servicos") {
      for (const sv of it.itens ?? []) {
        g.push([
          `   ${sv.label}`,
          sv.quantity,
          formatBRL(sv.unit_cents),
          formatBRL(sv.total_cents),
        ]);
      }
      // sem item detalhado mas com valor: mostra uma linha só com o total
      if ((it.itens ?? []).length === 0) {
        g.push([
          "   Serviços e módulos",
          it.quantidade || "",
          "",
          formatBRL(it.total_cents),
        ]);
      }
      continue;
    }
    item(it.titulo, it.quantidade ?? 0, it.unit_cents ?? 0, it.total_cents);
    if (it.observacao) g.push([`   ${it.observacao}`, "", "", ""]);
  }
  g.push(["TOTAL DO MÊS", "", "", formatBRL(os.total_cents)]);
  g.push([]);

  // --- movimento de veículos
  if (r.movimento_veiculos.length) {
    g.push(["MOVIMENTO DE PLACAS NO MÊS"]);
    g.push(["Tipo", "Quantidade", "Motivo", "Observação", "Quando"]);
    for (const m of r.movimento_veiculos) {
      g.push([
        m.tipo,
        m.quantidade,
        m.motivo ?? "",
        m.observacao ?? "",
        new Date(m.quando).toLocaleDateString("pt-BR"),
      ]);
    }
    g.push([]);
  }

  // --- cancelamentos
  if (r.cancelamentos.length) {
    g.push(["CANCELAMENTOS DO MÊS"]);
    g.push(["ICCID", "Linha", "Placa", "Modelo", "Operadora", "Tipo", "Quando", "Taxa"]);
    for (const c of r.cancelamentos) {
      g.push([
        c.iccid,
        c.msisdn ?? "",
        c.placa ?? "",
        c.modelo ?? "",
        c.operadora ?? "",
        c.tipo,
        new Date(c.quando).toLocaleDateString("pt-BR"),
        formatBRL(c.taxa_cents),
      ]);
    }
    g.push([]);
  }

  // --- detalhe das linhas
  g.push(["LINHAS VINCULADAS"]);
  g.push(["ICCID", "Linha", "IMEI", "Placa", "Veículo", "Operadora", "Situação"]);
  for (const l of r.linhas) {
    g.push([
      l.iccid,
      l.msisdn ?? "",
      l.imei ?? "",
      l.placa ?? "",
      l.modelo ?? "",
      l.operadora ?? "",
      situacao(l.situacao),
    ]);
  }

  return g;
}

/** Planilha (.xlsx) com o relatório e uma aba só das linhas. */
export async function gerarRelatorioXlsx(r: MonthlyReport): Promise<Blob> {
  const X = await import("@e965/xlsx");
  const wb = X.utils.book_new();

  const grade = gradeRelatorio(r);
  const ws = X.utils.aoa_to_sheet(grade);
  // tudo como texto: ICCID e IMEI não podem virar número (perdem dígito)
  for (const [addr, cell] of Object.entries(ws)) {
    if (addr.startsWith("!")) continue;
    if (cell && typeof cell === "object") {
      cell.t = "s";
      delete (cell as { f?: unknown }).f;
      cell.z = "@";
    }
  }
  ws["!cols"] = [{ wch: 34 }, { wch: 20 }, { wch: 22 }, { wch: 18 }, { wch: 22 }, { wch: 16 }, { wch: 20 }];
  X.utils.book_append_sheet(wb, ws, "Relatório");

  // aba só das linhas, para quem quiser filtrar
  const cab = ["ICCID", "Linha", "IMEI", "Placa", "Veículo", "Operadora", "Situação"];
  const corpo = r.linhas.map((l) => [
    l.iccid,
    l.msisdn ?? "",
    l.imei ?? "",
    l.placa ?? "",
    l.modelo ?? "",
    l.operadora ?? "",
    situacao(l.situacao),
  ]);
  const ws2 = X.utils.aoa_to_sheet([cab, ...corpo]);
  for (const [addr, cell] of Object.entries(ws2)) {
    if (addr.startsWith("!")) continue;
    if (cell && typeof cell === "object") {
      cell.t = "s";
      delete (cell as { f?: unknown }).f;
      cell.z = "@";
    }
  }
  ws2["!cols"] = cab.map(() => ({ wch: 22 }));
  X.utils.book_append_sheet(wb, ws2, "Linhas");

  const bytes: Uint8Array = X.write(wb, { type: "array", bookType: "xlsx" });
  return new Blob([new Uint8Array(bytes)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

/** PDF com o mesmo conteúdo, paginado. */
/**
 * Documento do relatório no formato Word (.docx).
 *
 * Antes esta função era chamada de "PDF" e o arquivo era entregue com extensão
 * `.pdf` — mas o conteúdo é um `.docx` (começa com PK, um ZIP). Por isso o
 * leitor de PDF recusava o arquivo e dava erro ao abrir.
 */
export async function gerarRelatorioDocx(r: MonthlyReport): Promise<Blob> {
  const D = await import("docx");
  const os = r.ordem_servico;
  const s = r.resumo_linhas;

  const txt = (t: string, opt: { bold?: boolean; size?: number } = {}) =>
    new D.Paragraph({
      children: [new D.TextRun({ text: t, size: opt.size ?? 20, ...(opt.bold ? { bold: true } : {}) })],
      spacing: { after: 60 },
    });

  const tabela = (cab: string[], linhas: string[][], larguras?: number[]) =>
    new D.Table({
      width: { size: 9026, type: D.WidthType.DXA },
      ...(larguras ? { columnWidths: larguras } : {}),
      rows: [
        new D.TableRow({
          children: cab.map(
            (c) =>
              new D.TableCell({
                shading: { fill: "1E3A5F" },
                margins: { top: 60, bottom: 60, left: 100, right: 100 },
                children: [
                  new D.Paragraph({
                    children: [new D.TextRun({ text: c, bold: true, color: "FFFFFF", size: 18 })],
                  }),
                ],
              }),
          ),
        }),
        ...linhas.map(
          (lin) =>
            new D.TableRow({
              children: lin.map(
                (c) =>
                  new D.TableCell({
                    margins: { top: 50, bottom: 50, left: 100, right: 100 },
                    children: [new D.Paragraph({ children: [new D.TextRun({ text: c, size: 17 })] })],
                  }),
              ),
            }),
        ),
      ],
    });

  const blocos: (typeof D.Paragraph.prototype | typeof D.Table.prototype)[] = [];

  blocos.push(txt("CarBlock Rastreadores", { bold: true, size: 32 }));
  blocos.push(txt("Relatório mensal de serviços", { size: 24 }));
  blocos.push(txt(""));
  blocos.push(txt(`Cliente: ${r.revendedor.nome}`, { bold: true }));
  if (r.revendedor.razao_social) blocos.push(txt(`Razão social: ${r.revendedor.razao_social}`));
  if (r.revendedor.documento) blocos.push(txt(`CPF/CNPJ: ${r.revendedor.documento}`));
  if (r.revendedor.email) blocos.push(txt(`E-mail: ${r.revendedor.email}`));
  blocos.push(
    txt(`Competência: ${r.competencia} — ${dataBR(r.periodo.de)} a ${dataBR(r.periodo.ate)}`),
  );
  blocos.push(txt(reportOrigin(r)));
  blocos.push(txt(`Emitido em ${new Date(r.emissao.data).toLocaleString("pt-BR")}`));
  blocos.push(txt(""));

  // situação das linhas
  blocos.push(txt("Situação das linhas", { bold: true, size: 22 }));
  blocos.push(
    tabela(
      ["Total", "Ativas", "Aguardando", "Cancelamento", "Canceladas", "Reativação", "Inativas"],
      [
        [
          String(s.total ?? 0),
          String(s.ativas ?? 0),
          String(s.aguardando ?? 0),
          String(s.em_cancelamento ?? 0),
          String(s.canceladas ?? 0),
          String(s.reativacao ?? 0),
          String(s.inativas ?? 0),
        ],
      ],
    ),
  );
  blocos.push(txt(""));

  // ordem de serviço
  blocos.push(txt("Ordem de serviço do mês", { bold: true, size: 22 }));
  const linhasOs: string[][] = [];
  for (const it of os.itens) {
    if (it.tipo === "servicos") {
      for (const sv of it.itens ?? []) {
        linhasOs.push([sv.label, String(sv.quantity), formatBRL(sv.unit_cents), formatBRL(sv.total_cents)]);
      }
      if ((it.itens ?? []).length === 0) linhasOs.push([it.titulo, "0", "", formatBRL(0)]);
      continue;
    }
    linhasOs.push([
      it.titulo,
      String(it.quantidade ?? 0),
      it.tipo === "veiculos" && it.modo_preco === "unitario"
        ? formatBRL(it.valor_unitario_placa_cents ?? 0)
        : it.unit_cents
          ? formatBRL(it.unit_cents)
          : "",
      formatBRL(it.total_cents),
    ]);
    const veic = it.tipo === "veiculos" ? it : null;
    if (veic?.faixas?.length) {
      for (const f of veic.faixas) {
        linhasOs.push([`  faixa ${f.faixa}`, String(f.quantidade), formatBRL(f.unit_cents), formatBRL(f.total_cents)]);
      }
    }
  }
  linhasOs.push(["TOTAL DO MÊS", "", "", formatBRL(os.total_cents)]);
  blocos.push(tabela(["Item", "Qtd", "Unitário", "Total"], linhasOs, [4200, 1000, 1800, 2026]));
  blocos.push(txt(""));

  // cancelamentos
  if (r.cancelamentos.length) {
    blocos.push(txt("Cancelamentos do mês", { bold: true, size: 22 }));
    blocos.push(
      tabela(
        ["ICCID", "Placa", "Operadora", "Tipo", "Quando"],
        r.cancelamentos.map((c) => [
          c.iccid,
          c.placa ?? c.modelo ?? "",
          c.operadora ?? "",
          c.tipo,
          new Date(c.quando).toLocaleDateString("pt-BR"),
        ]),
        [2600, 1400, 2200, 1600, 1226],
      ),
    );
    blocos.push(txt(""));
  }

  // detalhe das linhas
  blocos.push(txt("Linhas vinculadas", { bold: true, size: 22 }));
  blocos.push(
    tabela(
      ["ICCID", "Linha", "IMEI", "Placa", "Operadora", "Situação"],
      r.linhas.map((l) => [
        l.iccid,
        l.msisdn ?? "",
        l.imei ?? "",
        l.placa ?? l.modelo ?? "",
        l.operadora ?? "",
        situacao(l.situacao),
      ]),
      [2400, 1300, 1900, 1200, 1400, 826],
    ),
  );

  const doc = new D.Document({
    styles: { default: { document: { run: { font: "Arial", size: 20 } } } },
    sections: [
      {
        properties: {
          page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } },
        },
        children: blocos,
      },
    ],
  });
  return D.Packer.toBlob(doc);
}


/**
 * PDF de verdade, feito com pdf-lib.
 *
 * Desenho o texto em colunas fixas, com paginação manual: quando a linha passa
 * do pé da página, abre outra. Fonte Helvetica (padrão do PDF) e acentuação
 * convertida para WinAnsi, que é o que a fonte simples do PDF entende.
 */
export async function gerarRelatorioPdf(r: MonthlyReport): Promise<Blob> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const fonte = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);

  const A4: [number, number] = [595.28, 841.89];
  const margem = 40;
  const larguraUtil = A4[0] - margem * 2;
  let pagina = pdf.addPage(A4);
  let y = A4[1] - margem;

  // pdf-lib usa WinAnsi: troca o que não existe na tabela
  const limpar = (t: string) =>
    String(t ?? "")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/\u00A0/g, " ")
      .replace(/[^\x20-\xFF]/g, "?");

  const escrever = (
    texto: string,
    opt: { x?: number; size?: number; bold?: boolean; cor?: [number, number, number]; larguraMax?: number } = {},
  ) => {
    const size = opt.size ?? 9;
    const f = opt.bold ? negrito : fonte;
    const max = opt.larguraMax ?? larguraUtil;
    const linhas = quebrar(limpar(texto), f, size, max);
    for (const linha of linhas) {
      if (y < margem + size + 4) {
        pagina = pdf.addPage(A4);
        y = A4[1] - margem;
      }
      pagina.drawText(linha, {
        x: opt.x ?? margem,
        y,
        size,
        font: f,
        color: opt.cor ? rgb(...opt.cor) : rgb(0.1, 0.1, 0.1),
      });
      y -= size + 3;
    }
  };

  /** Quebra o texto na largura disponível. */
  function quebrar(t: string, f: typeof fonte, size: number, max: number): string[] {
    if (!t) return [""];
    const palavras = t.split(/\s+/);
    const saida: string[] = [];
    let atual = "";
    for (const p of palavras) {
      const teste = atual ? `${atual} ${p}` : p;
      if (f.widthOfTextAtSize(teste, size) > max && atual) {
        saida.push(atual);
        atual = p;
      } else {
        atual = teste;
      }
    }
    if (atual) saida.push(atual);
    return saida;
  }

  const linha = (cor = 0.8) => {
    if (y < margem + 8) {
      pagina = pdf.addPage(A4);
      y = A4[1] - margem;
    }
    pagina.drawLine({
      start: { x: margem, y },
      end: { x: A4[0] - margem, y },
      thickness: 0.5,
      color: rgb(cor, cor, cor),
    });
    y -= 6;
  };

  const espaco = (n = 8) => {
    y -= n;
    if (y < margem + 20) {
      pagina = pdf.addPage(A4);
      y = A4[1] - margem;
    }
  };

  /** Tabela simples de colunas fixas: a primeira recebe o que sobra. */
  const tabela = (cab: string[], linhas: string[][], pesos: number[]) => {
    const soma = pesos.reduce((a, b) => a + b, 0);
    const larguras = pesos.map((p) => (p / soma) * larguraUtil);
    const desenha = (valores: string[], bold: boolean) => {
      const alturaNecessaria = 10;
      if (y < margem + alturaNecessaria) {
        pagina = pdf.addPage(A4);
        y = A4[1] - margem;
      }
      let x = margem;
      for (let i = 0; i < valores.length; i++) {
        const f = bold ? negrito : fonte;
        const size = 7.5;
        const texto = limpar(valores[i] ?? "");
        const cortado = cortar(texto, f, size, (larguras[i] ?? 0) - 4);
        pagina.drawText(cortado, { x, y, size, font: f, color: rgb(0.15, 0.15, 0.15) });
        x += larguras[i] ?? 0;
      }
      y -= 10;
    };
    const cortar = (t: string, f: typeof fonte, size: number, max: number) => {
      if (f.widthOfTextAtSize(t, size) <= max) return t;
      let corte = t;
      while (corte.length > 3 && f.widthOfTextAtSize(`${corte}...`, size) > max) {
        corte = corte.slice(0, -1);
      }
      return `${corte}...`;
    };
    desenha(cab, true);
    linha(0.7);
    for (const l of linhas) desenha(l, false);
  };

  const brl = (c: number) =>
    (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const dataBR = (iso?: string | null) => {
    if (!iso) return "";
    const [a, m, d] = iso.slice(0, 10).split("-");
    return `${d}/${m}/${a}`;
  };
  const situacaoTexto = (s: string) =>
    ({ ativo: "Ativo", cancelado: "Cancelado", aguardando_ativacao: "Aguardando ativação",
       em_cancelamento: "Em cancelamento", inativo: "Inativo", descartado: "Descartado",
       reativacao_solicitada: "Reativação" } as Record<string, string>)[s] ?? s;

  // --- cabeçalho
  escrever("CarBlock Rastreadores", { size: 16, bold: true });
  escrever("Relatório mensal de serviços", { size: 11, cor: [0.3, 0.3, 0.3] });
  espaco(6);
  escrever(`Cliente: ${r.revendedor.nome}`, { size: 10, bold: true });
  if (r.revendedor.razao_social) escrever(`Razão social: ${r.revendedor.razao_social}`);
  if (r.revendedor.documento) escrever(`CPF/CNPJ: ${r.revendedor.documento}`);
  if (r.revendedor.email) escrever(`E-mail: ${r.revendedor.email}`);
  escrever(`Competência: ${r.competencia} - ${dataBR(r.periodo.de)} a ${dataBR(r.periodo.ate)}`);
  escrever(reportOrigin(r), { size: 9 });
  escrever(`Emitido em ${new Date(r.emissao.data).toLocaleString("pt-BR")}`, { size: 8, cor: [0.4, 0.4, 0.4] });
  espaco(10);

  // --- situação das linhas
  const s = r.resumo_linhas;
  escrever("Situação das linhas", { size: 11, bold: true });
  espaco(2);
  escrever(
    `Total ${s.total ?? 0} · Ativas ${s.ativas ?? 0} · Aguardando ${s.aguardando ?? 0} · ` +
      `Em cancelamento ${s.em_cancelamento ?? 0} · Canceladas ${s.canceladas ?? 0} · ` +
      `Reativação ${s.reativacao ?? 0} · Inativas ${s.inativas ?? 0}`,
    { size: 8.5 },
  );
  espaco(10);

  // --- ordem de serviço
  escrever("Ordem de serviço do mês", { size: 11, bold: true });
  espaco(2);
  const linhasOs: string[][] = [];
  for (const it of r.ordem_servico.itens) {
    if (it.tipo === "servicos") {
      for (const sv of it.itens ?? []) {
        linhasOs.push([sv.label, String(sv.quantity), brl(sv.unit_cents), brl(sv.total_cents)]);
      }
      if ((it.itens ?? []).length === 0) linhasOs.push([it.titulo, "0", "", brl(0)]);
      continue;
    }
    linhasOs.push([
      it.titulo,
      String(it.quantidade ?? 0),
      // modo unitário tem um unitário real; nas faixas o valor muda por faixa
      it.tipo === "veiculos" && it.modo_preco === "unitario"
        ? brl(it.valor_unitario_placa_cents ?? 0)
        : it.tipo === "veiculos" && it.faixas?.length
          ? "por faixa"
          : it.unit_cents
          ? brl(it.unit_cents)
          : "",
      brl(it.total_cents),
    ]);
    if (it.tipo === "veiculos" && it.faixas?.length) {
      for (const f of it.faixas) {
        linhasOs.push([`  faixa ${f.faixa}`, String(f.quantidade), brl(f.unit_cents), brl(f.total_cents)]);
      }
      if (it.minimo_aplicado) linhasOs.push(["  mínimo aplicado", "", "", brl(it.minimo_cents ?? 0)]);
    }
  }
  linhasOs.push(["TOTAL DO MÊS", "", "", brl(r.ordem_servico.total_cents)]);
  tabela(["Item", "Qtd", "Unitário", "Total"], linhasOs, [5, 1, 2, 2]);
  espaco(10);

  // --- movimento de placas
  if (r.movimento_veiculos.length) {
    escrever("Movimento de placas no mês", { size: 11, bold: true });
    espaco(2);
    tabela(
      ["Tipo", "Qtd", "Motivo", "Quando"],
      r.movimento_veiculos.map((m) => [
        m.tipo,
        String(m.quantidade),
        m.motivo ?? m.observacao ?? "",
        dataBR(m.quando),
      ]),
      [2, 1, 4, 2],
    );
    espaco(10);
  }

  // --- cancelamentos
  if (r.cancelamentos.length) {
    escrever("Cancelamentos do mês", { size: 11, bold: true });
    espaco(2);
    tabela(
      ["ICCID", "Placa", "Operadora", "Tipo", "Quando"],
      r.cancelamentos.map((c) => [
        c.iccid,
        c.placa ?? c.modelo ?? "",
        c.operadora ?? "",
        c.tipo,
        dataBR(c.quando),
      ]),
      [4, 2, 3, 2, 2],
    );
    espaco(10);
  }

  // --- detalhe das linhas
  escrever("Linhas vinculadas", { size: 11, bold: true });
  espaco(2);
  tabela(
    ["ICCID", "Linha", "IMEI", "Placa", "Operadora", "Situação"],
    r.linhas.map((l) => [
      l.iccid,
      l.msisdn ?? "",
      l.imei ?? "",
      l.placa ?? l.modelo ?? "",
      l.operadora ?? "",
      situacaoTexto(l.situacao),
    ]),
    [4, 2, 3, 2, 2.5, 2.5],
  );

  const bytes = await pdf.save();
  return new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
}

export function nomeDoArquivo(r: MonthlyReport, ext: string): string {
  return nomeArquivo(r, ext);
}

/* ---------------------------------------------------------------------- */
/* Resumo de 1 página — o fechamento para conferir de vista               */
/* ---------------------------------------------------------------------- */

/**
 * Resumo de uma página (19/12/2026, pedido do dono).
 *
 * O relatório completo existe para o cliente conferir linha por linha, mas
 * para o fechamento do mês ele era confuso: 134 linhas junto com os totais,
 * e quem confere não sabia onde olhar. Este resumo responde só o que importa
 * em dez segundos: o que mudou no mês, quanto deu cada parcela e o total.
 * O detalhado continua separado, como anexo, para quando for pedido.
 */
export async function gerarResumoPdf(r: MonthlyReport): Promise<Blob> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const fonte = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);

  const A4: [number, number] = [595.28, 841.89];
  const margem = 48;
  const util = A4[0] - margem * 2;
  const pagina = pdf.addPage(A4);
  let y = A4[1] - margem;

  const limpar = (t: string) =>
    String(t ?? "")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/\u00A0/g, " ")
      .replace(/[^\x20-\xFF]/g, "?");

  const texto = (
    t: string,
    opt: {
      size?: number;
      bold?: boolean | undefined;
      cor?: [number, number, number] | undefined;
      x?: number;
      dir?: boolean;
    } = {},
  ) => {
    const size = opt.size ?? 9;
    const f = opt.bold ? negrito : fonte;
    pagina.drawText(limpar(t), {
      x: opt.x ?? margem,
      y,
      size,
      font: f,
      color: rgb(...(opt.cor ?? [0.12, 0.12, 0.12])),
    });
    if (!opt.dir) y -= size + 4;
  };

  const risco = (grossura = 0.6, cor = 0.8) => {
    pagina.drawLine({
      start: { x: margem, y },
      end: { x: A4[0] - margem, y },
      thickness: grossura,
      color: rgb(cor, cor, cor),
    });
    y -= 8;
  };

  /** Linha "rótulo ................ valor", alinhada à direita. */
  const linhaValor = (
    rotulo: string,
    valor: string,
    opt: { bold?: boolean | undefined; size?: number } = {},
  ) => {
    const size = opt.size ?? 10;
    texto(rotulo, { size, bold: opt.bold });
    const f = opt.bold ? negrito : fonte;
    const largura = f.widthOfTextAtSize(limpar(valor), size);
    pagina.drawText(limpar(valor), {
      x: A4[0] - margem - largura,
      y: y + size + 4,
      size,
      font: f,
      color: rgb(0.12, 0.12, 0.12),
    });
  };

  const os = r.ordem_servico;
  const s = r.resumo_linhas;
  const veic = os.itens.find((i) => i.tipo === "veiculos");
  const chipsItem = os.itens.find((i) => i.tipo === "chips_ativos");
  const cancelItem = os.itens.find((i) => i.tipo === "cancelamentos");
  const servItem = os.itens.find((i) => i.tipo === "servicos");

  // ---- cabeçalho
  texto("CarBlock Rastreadores", { size: 17, bold: true });
  texto(`${r.competencia} · ${reportOrigin(r)}`, { size: 10.5, cor: [0.4, 0.4, 0.4] });
  y -= 12;
  texto(r.revendedor.nome, { size: 14, bold: true });
  if (r.revendedor.documento)
    texto(`CPF/CNPJ ${r.revendedor.documento}`, { size: 9, cor: [0.45, 0.45, 0.45] });
  texto(`Período ${dataBR(r.periodo.de)} a ${dataBR(r.periodo.ate)}`, {
    size: 9,
    cor: [0.45, 0.45, 0.45],
  });
  y -= 14;
  risco(1, 0.55);

  // ---- 1) o que mudou no mês
  texto("O QUE MUDOU NO MÊS", { size: 9.5, bold: true, cor: [0.25, 0.25, 0.55] });
  y -= 4;
  const entradas = r.movimento_veiculos
    .filter((m) => m.tipo === "entrada")
    .reduce((a, m) => a + m.quantidade, 0);
  const saidas = r.movimento_veiculos
    .filter((m) => m.tipo === "saida")
    .reduce((a, m) => a + m.quantidade, 0);

  /** "Rótulo: 12 — detalhe", número logo ao lado do rótulo. */
  const itemContagem = (rotulo: string, qtd: number, detalhe?: string) => {
    const f = negrito;
    const rf = fonte;
    pagina.drawText(limpar(rotulo), { x: margem, y, size: 11, font: rf, color: rgb(0.18, 0.18, 0.2) });
    const xRot = margem + rf.widthOfTextAtSize(limpar(rotulo), 11) + 6;
    pagina.drawText(String(qtd), { x: xRot, y, size: 13, font: f, color: rgb(0.1, 0.1, 0.12) });
    if (detalhe) {
      const xDet = xRot + f.widthOfTextAtSize(String(qtd), 13) + 8;
      pagina.drawText(limpar(detalhe), { x: xDet, y: y + 1, size: 8.8, font: rf, color: rgb(0.5, 0.5, 0.5) });
    }
    y -= 20;
  };

  itemContagem(
    "Placas:",
    veic?.quantidade ?? 0,
    entradas || saidas ? `entraram ${entradas} · saíram ${saidas}` : undefined,
  );
  const dCh = chipsItem?.detalhe;
  itemContagem(
    "Chips cobrados:",
    chipsItem?.quantidade ?? 0,
    dCh
      ? `${dCh.ativos ?? 0} em uso · ${dCh.aguardando_ativacao ?? 0} sem uso · ${dCh.cancelados_nao_cobrados ?? 0} cancelados (não cobrados)`
      : undefined,
  );
  if (r.cancelamentos.length) {
    itemContagem("Cancelamentos no mês:", r.cancelamentos.length);
  }
  y -= 10;
  risco();

  // ---- 2) os valores
  texto("VALORES DO MÊS", { size: 9.5, bold: true, cor: [0.25, 0.25, 0.55] });
  y -= 4;

  const detalheVeic =
    veic?.modo_preco === "unitario"
      ? `${veic.quantidade ?? 0} × ${formatBRL(veic.valor_unitario_placa_cents ?? 0)}`
      : `${veic?.quantidade ?? 0} placas por faixa`;
  linhaValor(`Veículos — ${detalheVeic}`, formatBRL(veic?.total_cents ?? 0), { size: 11.5 });
  // no modo faixas, cada faixa aplicada aparece embaixo (é o que se confere)
  if (veic?.modo_preco !== "unitario") {
    for (const fx of veic?.faixas ?? []) {
      texto(
        `   ${fx.quantidade} em ${fx.faixa} × ${formatBRL(fx.unit_cents)} = ${formatBRL(fx.total_cents)}`,
        { size: 8.8, cor: [0.5, 0.5, 0.5] },
      );
    }
  }
  y -= 6;
  if (veic?.minimo_aplicado) {
    texto(`   mensalidade mínima de ${formatBRL(veic.minimo_cents ?? 0)} aplicada`, {
      size: 8.5,
      cor: [0.55, 0.4, 0.1],
    });
  }

  y -= 3;
  linhaValor(
    `Chips — ${chipsItem?.quantidade ?? 0} × ${formatBRL(chipsItem?.unit_cents ?? 0)}`,
    formatBRL(chipsItem?.total_cents ?? 0),
    { size: 11.5 },
  );

  for (const sv of servItem?.itens ?? []) {
    y -= 3;
    linhaValor(`${sv.label} — ${sv.quantity} × ${formatBRL(sv.unit_cents)}`, formatBRL(sv.total_cents), {
      size: 11.5,
    });
  }
  if (!(servItem?.itens ?? []).length && servItem?.total_cents) {
    linhaValor("Serviços e módulos", formatBRL(servItem.total_cents), { size: 10 });
  }

  for (const fee of [cancelItem, os.itens.find((i) => i.tipo === "reativacoes")]) {
    if (fee?.total_cents) {
      linhaValor(fee.titulo + " (" + fee.quantidade + ")", formatBRL(fee.total_cents), { size: 10 });
    }
  }

  y -= 12;
  // caixa do total: é o número que todo mundo procura primeiro
  const alturaCaixa = 42;
  pagina.drawRectangle({
    x: margem,
    y: y - alturaCaixa + 12,
    width: util,
    height: alturaCaixa,
    color: rgb(0.94, 0.95, 0.98),
    borderColor: rgb(0.78, 0.8, 0.86),
    borderWidth: 0.8,
  });
  const yTotal = y - 6;
  pagina.drawText("TOTAL DO MÊS", {
    x: margem + 14,
    y: yTotal,
    size: 11,
    font: negrito,
    color: rgb(0.3, 0.33, 0.45),
  });
  const textoTotal = limpar(formatBRL(os.total_cents));
  const larguraTotal = negrito.widthOfTextAtSize(textoTotal, 20);
  pagina.drawText(textoTotal, {
    x: A4[0] - margem - 14 - larguraTotal,
    y: yTotal - 4,
    size: 20,
    font: negrito,
    color: rgb(0.1, 0.1, 0.15),
  });
  y -= alturaCaixa + 8;

  // ---- 3) o que foi cobrado, em uma frase
  y -= 6;
  texto("COMO FOI CALCULADO", { size: 9.5, bold: true, cor: [0.25, 0.25, 0.55] });
  y -= 4;
  const explicacao =
    `Veículos: ${veic?.modo_preco === "unitario" ? `${veic?.quantidade ?? 0} placas × ${formatBRL(veic?.valor_unitario_placa_cents ?? 0)}` : "cálculo progressivo por faixa"}. ` +
    `Chips: ${chipsItem?.quantidade ?? 0} × ${formatBRL(chipsItem?.unit_cents ?? 0)} — todos os chips vinculados, inclusive os que aguardam ativação e os sem uso. ` +
    `Serviços e módulos: valor fixo mensal.`;
  const f = fonte;
  const palavras = limpar(explicacao).split(/\s+/);
  let atual = "";
  for (const p of palavras) {
    const teste = atual ? `${atual} ${p}` : p;
    if (f.widthOfTextAtSize(teste, 9.2) > util && atual) {
      pagina.drawText(atual, { x: margem, y, size: 9.2, font: f, color: rgb(0.38, 0.38, 0.38) });
      y -= 9.2 + 4;
      atual = p;
    } else {
      atual = teste;
    }
  }
  if (atual) {
    pagina.drawText(atual, { x: margem, y, size: 9.2, font: f, color: rgb(0.38, 0.38, 0.38) });
    y -= 12;
  }

  // ---- rodapé
  const rodape = `Emitido em ${new Date(r.emissao.data).toLocaleString("pt-BR")} · ${r.emissao.empresa_nome} · ${r.emissao.empresa_email}`;
  pagina.drawText(limpar(rodape), {
    x: margem,
    y: margem - 12,
    size: 7.5,
    font: fonte,
    color: rgb(0.55, 0.55, 0.55),
  });
  pagina.drawText(
    limpar("O detalhe linha por linha fica no relatório completo, como anexo."),
    { x: margem, y: margem - 22, size: 7.5, font: fonte, color: rgb(0.55, 0.55, 0.55) },
  );

  const bytes = await pdf.save();
  return new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
}

export function nomeDoResumo(r: MonthlyReport, ext = "pdf"): string {
  return nomeArquivo(r, ext).replace("Relatorio-", "Fechamento-");
}

export function reportWarning(
  report: Pick<MonthlyReport,"origem"|"competencia"|"ordem_servico">,
  month: string,
  invoice?: {status:string; total_cents:number; competence:string}
) {
  if (report.competencia !== month || (invoice && invoice.competence !== month))
    return "Competência divergente. Gere novamente o demonstrativo.";
  if (invoice?.status==="cancelada") return "Fatura cancelada. Confira o histórico antes de emitir o demonstrativo.";
  if ((invoice && report.origem === "previa") || (!invoice && report.origem === "fechado"))
    return "A situação da fatura mudou. Gere novamente o demonstrativo.";
  if (invoice && invoice.total_cents !== report.ordem_servico.total_cents)
    return `O demonstrativo soma ${formatBRL(report.ordem_servico.total_cents)} e a fatura registra ${formatBRL(invoice.total_cents)}. Confira os lançamentos antes de exportar ou enviar.`;
  return "";
}
