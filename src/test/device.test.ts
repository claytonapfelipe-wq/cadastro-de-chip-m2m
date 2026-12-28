import { expect, it } from "vitest";
import { deviceCommand, deviceMeta, deviceType } from "@/lib/device";
it("separa navegador de rede e não envia o agente inteiro ao histórico", () => {
  const h = new Headers({
    "user-agent": "Mozilla (Windows NT 10.0) Chrome/123 Edg/120",
    "x-forwarded-for": "192.0.2.1, 198.51.100.2",
  });
  expect(deviceMeta(h)).toEqual({
    agent: "Computador · Windows · Edge",
    ip: "192.0.2.1",
    place: "",
  });
  h.set("cf-connecting-ip", "2001:db8::1");
  expect(deviceMeta(h).ip).toBe("2001:db8::1");
  h.set("cf-connecting-ip", "inválido");
  expect(deviceMeta(h).ip).toBe("Indisponível");
  expect(deviceType("iPhone Mobile Safari/18")).toBe("Celular · iOS · Safari");
  expect(deviceType("Android Chrome/123")).toBe("Tablet · Android · Chrome");
});
it("valida o destino e a ação de administração", () => {
  expect(deviceCommand.safeParse({ op: "block", target: "" }).success).toBe(false);
  expect(deviceCommand.safeParse({ op: "unknown", target: crypto.randomUUID() }).success).toBe(
    false,
  );
});
