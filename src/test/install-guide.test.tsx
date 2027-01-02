import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { installCapture, installGuide } from "@/lib/install-guide";
import { BotaoInstalar } from "@/components/app/BotaoInstalar";
import { registerServiceWorker } from "@/lib/pwa";

it.each([
  ["Linux Chrome/122", "Linux", 0, "Linux (Chrome)", "barra de endereço"],
  ["Windows NT Chrome/129 Edg/129", "Win32", 0, "Windows (Edge)", "Aplicativos"],
  ["Linux Firefox/128", "Linux", 0, "Linux (Firefox)", "Chrome ou Edge"],
  ["Macintosh Safari/604", "MacIntel", 5, "iPad (Safari)", "Compartilhar"],
  ["Macintosh Safari/604", "MacIntel", 0, "macOS (Safari)", "Dock"],
  ["iPhone CriOS/133 Safari/604", "iPhone", 5, "iPhone (Chrome)", "Safari"],
  [
    "Linux Android SamsungBrowser/24 Chrome/120",
    "Linux",
    5,
    "Android (Samsung Internet)",
    "Tela inicial",
  ],
  ["Linux Android; wv) Chrome/120", "Linux", 5, "Android (Navegador interno)", "externo"],
  ["CrOS Chrome/120", "Linux", 0, "ChromeOS (Chrome)", "Instalar"],
  ["Other", "", 0, "seu dispositivo (Navegador)", "Chrome ou Edge"],
] as const)("orienta %s", (ua, platform, touch, device, hint) => {
  const guide = installGuide(ua, platform, touch);
  expect(guide.device).toBe(device);
  expect(guide.steps.join(" ")).toContain(hint);
});
beforeAll(() => {
  new Function("window", installCapture)(window);
});
afterEach(() => {
  cleanup();
  window.__cbInstalled = false;
  window.__cbInstall = null;
  vi.restoreAllMocks();
});
function offer(prompt = vi.fn().mockResolvedValue(undefined), outcome = "accepted") {
  const e = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt,
    userChoice: Promise.resolve({ outcome }),
  });
  act(() => {
    window.dispatchEvent(e);
  });
  expect(e.defaultPrevented).toBe(true);
  return prompt;
}
const click = () => fireEvent.click(screen.getByRole("button", { name: "Instalar o aplicativo" }));
it("preserva o convite antes do login e o consome uma vez", async () => {
  const prompt = offer();
  render(<BotaoInstalar />);
  click();
  await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(window.__cbInstall).toBeNull();
});
it("após recusa permite consultar o guia e recebe novo convite", async () => {
  render(<BotaoInstalar />);
  offer(undefined, "dismissed");
  click();
  await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
  click();
  offer();
  expect(screen.getByText("Instalar agora")).toBeTruthy();
  act(() => {
    window.dispatchEvent(new Event("appinstalled"));
  });
  expect(screen.queryByRole("button")).toBeNull();
});
it("abre o guia quando o convite falha", async () => {
  render(<BotaoInstalar />);
  offer(vi.fn().mockRejectedValue(new Error("Unavailable")));
  click();
  expect(await screen.findByText(/não abriu a instalação/)).toBeTruthy();
});
it("registra o service worker mesmo após o carregamento", () => {
  const original = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");
  const register = vi.fn().mockResolvedValue({});
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { register } });
  try {
    vi.spyOn(document, "readyState", "get").mockReturnValue("complete");
    registerServiceWorker();
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/" });
  } finally {
    if (original) Object.defineProperty(navigator, "serviceWorker", original);
    else Reflect.deleteProperty(navigator, "serviceWorker");
  }
});
