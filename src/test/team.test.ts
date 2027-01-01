import { it, expect } from "vitest";
import { can, teamFeatures } from "@/lib/user-rules";
import { needsPin } from "@/lib/operation-policy";
it("separa operação da equipe e administração", () => {
  for (const key of Object.keys(teamFeatures) as Array<keyof typeof teamFeatures>)
    expect(can("colaborador", key)).toBe(true);
  expect(can("colaborador", "configuracoes.gerenciar")).toBe(false);
});
it("protege alterações e envios com PIN", () => {
  for (const op of ["send", "approve", "permissions", "unknown"])
    expect(needsPin("team", { op })).toBe(true);
  for (const op of ["save", "stage", "editModel", "createModel", "discard"])
    expect(needsPin("fleet", { op })).toBe(true);
  expect(needsPin("team", { op: "preview" })).toBe(false);
  expect(needsPin("fleet", { op: "progress" })).toBe(false);
});
