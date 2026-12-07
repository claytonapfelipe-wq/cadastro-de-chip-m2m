import { describe, it, expect } from "vitest";
import { movementReasons, movementReasonSchema, type MovementOperation } from "@/lib/movement-reasons";
describe("justificativas operacionais", () => {
  for (const operation of Object.keys(movementReasons) as MovementOperation[]) {
    it(`valida motivos de ${operation}`, () => {
      const schema = movementReasonSchema(operation);
      expect(schema.safeParse({ reason: "" }).success).toBe(false);
      expect(schema.safeParse({ reason: "inválido" }).success).toBe(false);
      expect(schema.safeParse({ reason: "Outros", description: "   " }).success).toBe(false);
      expect(schema.safeParse({ reason: "Outros", description: "Motivo detalhado" }).success).toBe(true);
      expect(schema.safeParse({ reason: movementReasons[operation][0] }).success).toBe(true);
    });
  }
});
