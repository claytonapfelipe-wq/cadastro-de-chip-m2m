import { describe, expect, it } from "vitest";
import { dashboardSchema, estoquePorFornecedor } from "@/lib/dashboard-rules";

describe("contrato do Dashboard", () => {
  it("aceita fornecedor sem novos pedidos e não descarta o painel inteiro", () => {
    const parsed = dashboardSchema.parse({
      estoque: [{
        supplier_id: "788a4085-b583-43d4-b1f9-7eb17d7e24ba",
        supplier_name: "Fornecedor", carrier_name: "Operadora",
        disponiveis: 3, aguardando: 0, estoque: 3, inativas: 0,
        minimo: 0, situacao: "sem_pedido",
      }],
      linhas: {
        total: 3, ativos: 3, em_uso: 0, livres: 3, aguardando: 0, reservadas: 0,
        em_cancelamento: 0, cancelados: 0, reativacao: 0, inativos: 0, descartados: 0,
      },
      tarefas: {
        pendentes: 0, da_equipe: 0, atrasadas: 0, hoje: 0,
        sem_dono: 0, concluidas_hoje: 0, concluidas_semana: 0, minhas: 0,
      },
      cancelamento: {
        pedidos_abertos: 0, processos: 0, atrasados: 0,
        reativacoes_pedidas: 0, lotes_30d: 0, linhas_30d: 0,
      },
      is_admin: false,
    });
    expect(parsed.linhas.ativos).toBe(3);
    expect(estoquePorFornecedor(parsed.estoque)[0]?.estoque).toBe(3);
    expect(parsed.estoque[0]?.situacao).toBe("sem_pedido");
  });
});
