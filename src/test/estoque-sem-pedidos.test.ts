import { describe, expect, it } from "vitest";
import { stockBoardSchema, agruparPorFornecedor } from "@/lib/stock-rules";

const par = {
  alert_key: "estoque:ef14a456-bce9-4260-962d-1ca8909c5ce5:sem",
  supplier_id: "ef14a456-bce9-4260-962d-1ca8909c5ce5",
  supplier_name: "Federal Sistemas", carrier_id: null, carrier_name: "Sem operadora",
  disponiveis: 8, aguardando: 0, estoque: 8, inativas: 0, minimo: 10,
  alerta_ligado: false, nao_pedir: true, supplier_nao_pedir: true,
  situacao: "sem_pedido", falta: 2, sugestao_pedido: 7,
  pedido_pendente: false
};
describe("estoque descontinuado", () => {
  it("aceita bloqueio global e mantém linhas contadas no estoque", () => {
    const board = stockBoardSchema.parse({
      rows: [par], resumo: { disponiveis: 8, aguardando: 0, estoque: 8, inativas: 0, abaixo: 0, zerados: 0, pares: 1 }
    });
    expect(board.rows[0]?.supplier_nao_pedir).toBe(true);
    expect(board.rows[0]?.estoque).toBe(8);
    expect(agruparPorFornecedor(board.rows)[0]?.pares.length).toBe(1);
  });
});
