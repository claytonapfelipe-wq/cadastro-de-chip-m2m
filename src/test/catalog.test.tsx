import { render, fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Fleet } from "@/components/app/Fleet";
import type { useFleet } from "@/lib/use-fleet";

it("cria variante com tecnologia independente e abre edição do modelo", () => {
  const mutate = vi.fn();
  const state = {
    data: { admin: true, lines: [] },
    save: { mutate },
    catalog: {
      data: [{ ref: "a", key: "M16", model: "M16", tech: "4G", revision: 1, parent: null }],
    },
  } as unknown as ReturnType<typeof useFleet>;
  render(<Fleet state={state} active monthly={0} />);
  fireEvent.click(screen.getByText(/Catálogo de rastreadores/));
  fireEvent.click(screen.getByText("Criar variante"));
  fireEvent.change(screen.getByLabelText(/Modelo principal/), { target: { value: "a" } });
  fireEvent.change(screen.getByLabelText(/Nome completo da variante/), {
    target: { value: "M16 B" },
  });
  fireEvent.change(screen.getByLabelText(/Tecnologia/), { target: { value: "2G" } });
  fireEvent.click(screen.getByText("Salvar"));
  expect(mutate).toHaveBeenCalledWith(
    expect.objectContaining({ op: "createModel", parent: "a", tech: "2G", model: "M16 B" }),
    expect.anything(),
  );
  fireEvent.click(screen.getByText("Editar"));
  expect(screen.getByLabelText(/Tecnologia/)).toHaveValue("4G");
});

it("libera linhas e catálogo separadamente para o colaborador", () => {
  const state = {
    data: { admin: false, manage: true, models: false, lines: [] },
    catalog: { data: [] },
    save: { mutate: vi.fn() },
  } as unknown as ReturnType<typeof useFleet>;
  const { rerender } = render(<Fleet state={state} active monthly={0} />);
  expect(screen.getByText("Adicionar chip do cliente")).toBeInTheDocument();
  fireEvent.click(screen.getByText(/Catálogo de rastreadores/));
  expect(screen.queryByText("Criar variante")).toBeNull();
  const data = { admin: false, manage: false, models: true, lines: [] };
  rerender(<Fleet state={{ ...state, data }} active monthly={0} />);
  expect(screen.queryByText("Adicionar chip do cliente")).toBeNull();
  expect(screen.getByText("Criar variante")).toBeInTheDocument();
});
