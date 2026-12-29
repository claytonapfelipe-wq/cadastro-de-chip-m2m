/** Tipos do relatório mensal do revendedor (15/12/2026). */

export type ReportItem = {
  tipo: string;
  titulo: string;
  quantidade?: number;
  unit_cents?: number;
  total_cents: number;
  observacao?: string;
  minimo_aplicado?: boolean;
  minimo_cents?: number;
  /** "faixas" ou "unitario" — como os veículos deste item foram cobrados. */
  modo_preco?: "faixas" | "unitario";
  valor_unitario_placa_cents?: number;
  /** Situação dos chips cobrados neste item (resumo de 1 página). */
  detalhe?: {
    ativos?: number;
    aguardando_ativacao?: number;
    cancelados_nao_cobrados?: number;
  };
  faixas?: { faixa: string; quantidade: number; unit_cents: number; total_cents: number }[];
  itens?: { label: string; kind: string; quantity: number; unit_cents: number; total_cents: number }[];
};

export type MonthlyReport = {
  origem?: "previa" | "legado" | "fechado";
  vencimento?: string | null;
  revendedor: {
    id: string;
    nome: string;
    razao_social: string | null;
    documento: string | null;
    contato: string;
    telefone: string | null;
    email: string | null;
  };
  competencia: string;
  periodo: { de: string; ate: string };
  emissao: { data: string; empresa_nome: string; empresa_email: string };
  ordem_servico: {
    itens: ReportItem[];
    total_cents: number;
    detalhe: {
      veiculos_cents: number;
      chips_cents: number;
      cancelamentos_cents: number;
      servicos_cents: number;
    };
  };
  resumo_linhas: {
    total?: number;
    ativas?: number;
    aguardando?: number;
    em_cancelamento?: number;
    canceladas?: number;
    reativacao?: number;
    inativas?: number;
    descartadas?: number;
    custo_ativos_cents?: number;
    venda_ativos_cents?: number;
    /** Chips que entram na cobrança (todo vinculado, menos cancelado/descartado). */
    cobrados?: number;
  };
  movimento_veiculos: {
    tipo: string;
    quantidade: number;
    motivo: string | null;
    observacao: string | null;
    quando: string;
  }[];
  cancelamentos: {
    iccid: string;
    msisdn: string | null;
    placa: string | null;
    modelo: string | null;
    operadora: string | null;
    tipo: string;
    quando: string;
    taxa_cents: number;
  }[];
  linhas: {
    iccid: string;
    msisdn: string | null;
    imei: string | null;
    placa: string | null;
    modelo: string | null;
    operadora: string | null;
    situacao: string;
    custo_cents: number | null;
    venda_cents: number | null;
    ativada_em: string | null;
    cancelada_em: string | null;
  }[];
};

/** Resumo por revendedor para o quadro da tela de Revendedores. */
export type ResellerLinesSummary = {
  id: string;
  nome: string;
  active: boolean;
  total: number;
  ativas: number;
  aguardando: number;
  em_cancelamento: number;
  canceladas: number;
  reativacao: number;
  inativas: number;
  descartadas: number;
  chip_unit_cents: number;
  custo_ativos_cents: number;
  venda_ativos_cents: number;
};
