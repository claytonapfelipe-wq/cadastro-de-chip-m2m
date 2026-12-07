import { describe, it, expect } from "vitest";
import { chipBindingOverview, holderDescription, type TakenChip } from "@/lib/reseller-contracts";

const chip = {
  id: "11111111-1111-4111-8111-111111111111",
  iccid: "89555100000001500194",
  msisdn: "5511936005525",
  status: "ativo",
};

describe("vínculo exclusivo do chip", () => {
  it("descreve chip com cliente final", () => {
    const c: TakenChip = { ...chip, holder_kind: "cliente", holder_name: "Jonathan Soares" };
    expect(holderDescription(c)).toBe(
      "Vinculado ao cliente Jonathan Soares — não disponível",
    );
  });

  it("descreve chip com revendedor", () => {
    const c: TakenChip = { ...chip, holder_kind: "revendedor", holder_name: "Foz Tracker" };
    expect(holderDescription(c)).toBe(
      "Vinculado ao revendedor Foz Tracker — não disponível",
    );
  });

  it("separa chips livres dos ocupados", () => {
    const d = chipBindingOverview.safeParse({
      available: [{ ...chip, id: "22222222-2222-4222-8222-222222222222" }],
      taken: [{ ...chip, holder_kind: "cliente", holder_name: "Cliente X" }],
    });
    expect(d.success).toBe(true);
    if (d.success) {
      expect(d.data.available).toHaveLength(1);
      expect(d.data.taken).toHaveLength(1);
    }
  });

  it("recusa ocupado sem identificação de quem está com ele", () => {
    const d = chipBindingOverview.safeParse({
      available: [],
      taken: [chip],
    });
    expect(d.success).toBe(false);
  });

  it("recusa tipo de dono desconhecido", () => {
    const d = chipBindingOverview.safeParse({
      available: [],
      taken: [{ ...chip, holder_kind: "instalador", holder_name: "Fulano" }],
    });
    expect(d.success).toBe(false);
  });
});
