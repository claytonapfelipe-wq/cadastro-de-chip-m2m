import { expect, it, vi } from "vitest";
import { prepareReport } from "@/lib/api/reports.server";
type DB = Parameters<typeof prepareReport>[0];
const f = { kind: "eventos" as const, from: "2026-03-31", to: "2026-03-31", q: "" };
it("verifica administrador antes de ler registros ou auditar", async () => {
  const from = vi.fn();
  const db = { from, rpc: vi.fn(async () => ({ data: false, error: null })) } as unknown as DB;
  await expect(prepareReport(db, db, "user", f)).rejects.toThrow(/administradores/);
  expect(from).not.toHaveBeenCalled();
});
it("inclui o dia inteiro de Brasília e registra a preparação", async () => {
  const q = {
    select: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    data: [],
    error: null,
  };
  const db = {
    from: () => q,
    rpc: vi.fn(async () => ({ data: true, error: null })),
  } as unknown as DB;
  const insert = vi.fn().mockResolvedValue({ error: null });
  const admin = { from: () => ({ insert }) } as unknown as DB;
  await prepareReport(db, admin, "admin", f);
  expect(q.gte).toHaveBeenCalledWith("created_at", "2026-03-31T03:00:00.000Z");
  expect(q.lt).toHaveBeenCalledWith("created_at", "2026-04-01T03:00:00.000Z");
  expect(insert).toHaveBeenCalledWith(
    expect.objectContaining({ actor_id: "admin", action: "exportacao_preparada" }),
  );
  insert.mockResolvedValueOnce({ error: { message: "falha" } });
  await expect(prepareReport(db, admin, "admin", f)).rejects.toThrow(/registrar/);
});
