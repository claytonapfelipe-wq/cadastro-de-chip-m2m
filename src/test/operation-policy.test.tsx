import { expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { needsPin, needsCarrier } from "@/lib/operation-policy";
import { DecisionDialog } from "@/components/app/DecisionDialog";
import { decide } from "@/lib/decision";
it("distingue primeiro vínculo e alterações de titular", () => {
  for (const expected of [null, "a", "b"]) {
    const data = { expected, customer: "a" };
    expect(needsPin("assignment", data)).toBe(expected === "b");
    expect(needsPin("chip", { holder: data })).toBe(expected === "b");
  }
  expect(needsPin("chip", { holder: { expected: "a", customer: null } })).toBe(true);
  for (const op of ["create", "link", "edit"]) expect(needsPin("tag", { op })).toBe(false);
  for (const op of ["transfer", "cancelada", "descartada", "excluida", "inativa"])
    expect(needsPin("tag", { op })).toBe(true);
  expect(needsPin("partner", { vinculo: false })).toBe(true);
  expect(needsPin("partner", { vinculo: true })).toBe(false);
  expect(needsPin("action", { action: "chip_reativado" })).toBe(false);
  expect(needsPin("action", { action: "chip_cancelado" })).toBe(true);
  expect(needsCarrier("conference", { result: "nao_cancelado" })).toBe(true);
  expect(needsCarrier("conference", { result: "cancelado" })).toBe(false);
});
it("não avança com Não e permite sair sem registrar", async () => {
  const done = vi.fn();
  const view = render(<DecisionDialog />);
  act(() => {
    void decide("Enviou?", "Confira", true).then(done);
  });
  fireEvent.click(screen.getByText("Não"));
  expect(screen.getByRole("alert")).toBeTruthy();
  await Promise.resolve();
  expect(done).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Voltar sem registrar"));
  await Promise.resolve();
  expect(done).toHaveBeenCalledWith(false);
  act(() => {
    void decide("Enviou?", "Confira", true).then(done);
  });
  fireEvent.click(screen.getByText("Sim, já enviei"));
  await Promise.resolve();
  expect(done).toHaveBeenLastCalledWith(true);
  view.unmount();
});
