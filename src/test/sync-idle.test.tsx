import { act, renderHook } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { useEstadoSincronizacao } from "@/lib/use-sync";
const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(async () => {}),
  subscribe: vi.fn((fn: (status: string) => void) => {
    fn("SUBSCRIBED");
    return {};
  }),
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => mocks }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { access_token: "test" } } }) },
    realtime: { setAuth: async () => {} },
    channel: () => ({ on: () => ({ subscribe: mocks.subscribe }) }),
    removeChannel: vi.fn(),
  },
}));
it("limita atualizações repetidas sem eventos e mantém a recuperação após queda", async () => {
  vi.useFakeTimers();
  const hook = renderHook(() => useEstadoSincronizacao());
  try {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(180000);
    });
    expect(mocks.invalidateQueries).toHaveBeenCalledTimes(1);
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120000);
    });
    expect(mocks.invalidateQueries).toHaveBeenCalledTimes(1);
    visibility.mockRestore();
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(mocks.invalidateQueries).toHaveBeenCalledTimes(2);
    await act(async () => {
      mocks.subscribe.mock.calls[0]![0]("CHANNEL_ERROR");
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(mocks.invalidateQueries).toHaveBeenCalledTimes(3);
  } finally {
    hook.unmount();
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});
