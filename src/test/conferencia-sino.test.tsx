import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { ConferenceDialog } from "@/components/app/ConferenceDialogs";

const check = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/api/conferences.functions", () => ({
  conferenceCheckFn: check,
  conferenceHistoryFn: vi.fn(),
}));

afterEach(() => { cleanup(); check.mockReset(); });

it.each([
  ["Linha cancelada", "Confirmar cancelamento", "cancelado"],
  ["Reenviar para cancelamento", "Confirmar reenvio", "nao_cancelado"],
])("exige revisão e confirmação para %s", async (choice, confirmation, result) => {
  const chip = { id: "d4527e6a-a1b5-490a-b121-a606a66e00a1", revision: 3, iccid: "123", msisdn: "5511990000000" };
  const saved = vi.fn();
  check.mockResolvedValue({});
  render(<QueryClientProvider client={new QueryClient()}>
    <ConferenceDialog fromBell chip={chip} onSaved={saved} onClose={vi.fn()} />
  </QueryClientProvider>);
  expect(screen.getByText(/5511990000000/)).toBeTruthy();
  expect(screen.getByText("Confirmar resultado").hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByText(choice));
  expect(check).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(confirmation));
  await waitFor(() => expect(saved).toHaveBeenCalledWith(result));
  expect(check).toHaveBeenCalledWith({ data: { chip: chip.id, revision: 3, result, notes: "", confirm: true } });
});
