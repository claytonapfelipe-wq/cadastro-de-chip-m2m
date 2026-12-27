import { describe, expect, it, vi } from "vitest";
import { CHIP_SYNC_KEYS, atualizarIndicadoresDeChips } from "@/lib/chip-sync";

describe("sincronização entre chips, cancelamento e alertas", () => {
  it("atualiza painel, sininho, conferências e listas após uma mudança", () => {
    const invalidateQueries = vi.fn().mockResolvedValue(undefined);
    atualizarIndicadoresDeChips({ invalidateQueries } as never);
    expect(invalidateQueries).toHaveBeenCalledTimes(CHIP_SYNC_KEYS.length);
    for (const key of [
      "chip-finance", "chip-imei-check", "financial-lines", "stock-board",
      "dashboard-geral", "cancel-painel", "conferences",
      "linhas-em-cancelamento", "alerts-feed", "chips",
      "cancellation-attempts", "pedido-linhas"
    ]) {
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: [key] });
    }
  });
  it("não utiliza a chave antiga cancelamentos-painel", () => {
    expect(CHIP_SYNC_KEYS).toContain("cancel-painel");
    expect(CHIP_SYNC_KEYS).not.toContain("cancelamentos-painel");
  });
});
