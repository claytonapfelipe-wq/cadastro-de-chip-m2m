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
  g.push(["ICCID", "Linha", "IMEI", "Placa", "Veículo", "Operadora", "Situação", "Custo", "Venda"]);
  for (const l of r.linhas) {
    g.push([
      l.iccid,
      l.msisdn ?? "",
      l.imei ?? "",
      l.placa ?? "",
      l.modelo ?? "",
      l.operadora ?? "",
      situacao(l.situacao),
      l.custo_cents ? formatBRL(l.custo_cents) : "",
      l.venda_cents ? formatBRL(l.venda_cents) : "",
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
  ws["!cols"] = [{ wch: 34 }, { wch: 20 }, { wch: 22 }, { wch: 18 }, { wch: 22 }, { wch: 16 }, { wch: 20 }, { wch: 14 }, { wch: 14 }];
  X.utils.book_append_sheet(wb, ws, "Relatório");

  // aba só das linhas, para quem quiser filtrar
  const cab = ["ICCID", "Linha", "IMEI", "Placa", "Veículo", "Operadora", "Situação", "Custo", "Venda"];
  const corpo = r.linhas.map((l) => [
    l.iccid,
    l.msisdn ?? "",
    l.imei ?? "",
    l.placa ?? "",
    l.modelo ?? "",
    l.operadora ?? "",
    situacao(l.situacao),
    l.custo_cents ? formatBRL(l.custo_cents) : "",
    l.venda_cents ? formatBRL(l.venda_cents) : "",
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
