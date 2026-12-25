import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { saveFeedback } from "@/lib/save-feedback";
import { syncReminders } from "@/lib/reminder-sync";
import { AgendaDefaults } from "@/components/app/AgendaDefaults";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/reminder-sync", () => ({ syncReminders: vi.fn() }));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.resetAllMocks();
});
const defaults = { remind_time: "09:00", reminder_interval_minutes: "60", reminder_limit: "3" };
const remote = { push: false, tasks: {}, defaults };
function submit() {
  render(<AgendaDefaults id="a" />);
  fireEvent.click(screen.getByText("Preferências de novos lembretes"));
  fireEvent.click(screen.getByText("Salvar preferências"));
}
it("aguarda a confirmação antes de anunciar sucesso", async () => {
  let finish!: (value: typeof remote) => void;
  vi.mocked(syncReminders)
    .mockResolvedValueOnce(null)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
  submit();
  expect(toast.success).not.toHaveBeenCalled();
  finish(remote);
  await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
  expect(toast.error).not.toHaveBeenCalled();
});
it("diferencia salvamento local de sincronização", async () => {
  vi.mocked(syncReminders).mockResolvedValue(null);
  submit();
  await waitFor(() => expect(toast.warning).toHaveBeenCalledOnce());
  expect(toast.success).not.toHaveBeenCalled();
});
it("não confirma valores divergentes", async () => {
  vi.mocked(syncReminders)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ ...remote, defaults: { ...defaults, remind_time: "12:00" } });
  submit();
  await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  expect(toast.success).not.toHaveBeenCalled();
});
it("distingue queda de rede de uma falha confirmada e não expõe dados técnicos", () => {
  saveFeedback.error(new Error("Failed to fetch"));
  saveFeedback.error(new Error("senha-privada"));
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("confirmar"), expect.anything());
  expect(toast.error).toHaveBeenCalledWith("Não foi possível salvar.", expect.anything());
  expect(JSON.stringify(vi.mocked(toast.error).mock.calls)).not.toContain("senha-privada");
});
