import { it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function worker(windows: object[] = []) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const showNotification = vi.fn(),
    openWindow = vi.fn();
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    URL,
    self: {
      addEventListener: (k: string, fn: (event: unknown) => void) => {
        listeners[k] = fn;
      },
      location: { origin: "https://example.test" },
      clients: { matchAll: async () => windows, openWindow },
      registration: { showNotification },
    },
  });
  return {
    showNotification,
    openWindow,
    async emit(type: string, event: object) {
      let done: Promise<void> | undefined;
      listeners[type]!({
        ...event,
        waitUntil: (p: Promise<void>) => {
          done = p;
        },
      });
      await done;
    },
  };
}
it("recebe um único aviso privado sem revelar os dados da agenda", async () => {
  const w = worker();
  await w.emit("push", {
    data: {
      json: () => ({
        notification: { title: "sigiloso", body: "detalhes" },
        data: { tipo: "reminder", url: "/agenda" },
      }),
    },
  });
  expect(w.showNotification).toHaveBeenCalledTimes(1);
  expect(w.showNotification).toHaveBeenCalledWith(
    "CarBlock",
    expect.objectContaining({ body: "Confira sua agenda.", data: { url: "/agenda" } }),
  );
});
it.each([
  ["/agenda", "/agenda"],
  ["https://outside.invalid", "/tarefas"],
  ["//outside.invalid", "/tarefas"],
])("confere destino %s", async (url, target) => {
  const w = worker();
  await w.emit("notificationclick", { notification: { close: vi.fn(), data: { url } } });
  expect(w.openWindow).toHaveBeenCalledWith(target);
});
it("abre a reativação pelo aviso diário sem expor a linha", async () => {
  const w = worker();
  await w.emit("push", {
    data: {
      json: () => ({
        notification: { body: "ICCID sigiloso" },
        data: { tipo: "reminder", url: "/reativacao" },
      }),
    },
  });
  expect(w.showNotification).toHaveBeenCalledWith(
    "Chip Carblock",
    expect.objectContaining({
      body: "Reativação pendente. Confira se a linha já está ativa.",
      data: { url: "/reativacao" },
    }),
  );
  await w.emit("notificationclick", {
    notification: { close: vi.fn(), data: { url: "/reativacao" } },
  });
  expect(w.openWindow).toHaveBeenCalledWith("/reativacao");
});

it("preserva formulários em outra aba e foca o destino exato", async () => {
  const navigate = vi.fn();
  const focus = vi.fn();
  const w = worker([
    { url: "https://example.test/agenda", navigate },
    { url: "https://example.test/tarefas?foco=42", focus },
  ]);
  await w.emit("notificationclick", {
    notification: { close: vi.fn(), data: { url: "/tarefas?foco=42" } },
  });
  expect(navigate).not.toHaveBeenCalled();
  expect(focus).toHaveBeenCalledOnce();
  expect(w.openWindow).not.toHaveBeenCalled();
});

it("abre a agenda se a aba fechar durante o clique", async () => {
  const w = worker([
    { url: "https://example.test/agenda", focus: vi.fn().mockRejectedValue(new Error("closed")) },
  ]);
  await w.emit("notificationclick", { notification: { close: vi.fn(), data: { url: "/agenda" } } });
  expect(w.openWindow).toHaveBeenCalledWith("/agenda");
});

it("descarta um push expirado durante o período offline", async () => {
  const w = worker();
  await w.emit("push", {
    data: { json: () => ({ data: { tipo: "reminder", url: "/agenda", expiresAt: "1" } }) },
  });
  expect(w.showNotification).not.toHaveBeenCalled();
});
