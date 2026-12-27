import { expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { linkedLines } from "@/lib/api/customers.server";

it("busca 25 linhas e o último vínculo de cada uma numa única leitura após validar o acesso", async () => {
  const urls: URL[] = [];
  const request = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    urls.push(url);
    if (url.pathname.endsWith("/rpc/is_active_user")) return Response.json(true);
    return Response.json(
      Array.from({ length: 25 }, (_, i) => ({
        id: String(i),
        chip_history: i ? [{ created_at: "2026-12-01T14:00:00Z" }] : [],
      })),
      { headers: { "content-range": "25-49/51" } },
    );
  });
  const client = createClient<Database>("https://example.test", "test", {
    global: { fetch: request },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const data = await linkedLines(client, "user", "customer", 1);
  expect(request).toHaveBeenCalledTimes(2);
  const params = urls[1]!.searchParams;
  expect(params.get("chip_history.limit")).toBe("1");
  expect(params.get("chip_history.order")).toBe("created_at.desc,id.desc");
  expect(params.get("chip_history.action")).toBe("in.(chip_vinculado,chip_transferido)");
  expect(params.get("offset")).toBe("25");
  expect(data.total).toBe(51);
  expect(data.rows[0]?.linked_at).toBeNull();
  expect(data.rows[24]?.linked_at).toBe("2026-12-01T14:00:00Z");
});

it("mantém o estoque livre e aplica prazo manual antes do automático na busca urgente", async () => {
  const { availableStock } = await import("@/lib/api/customers.server");
  const urls: URL[] = [];
  const client = createClient<Database>("https://example.test", "test", {
    global: {
      fetch: async (input) => {
        const url = new URL(String(input));
        urls.push(url);
        return Response.json(url.pathname.endsWith("/rpc/is_active_user") ? true : []);
      },
    },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const filter = { supplier: "s", carrier: "c", page: 0, q: "89" };
  await availableStock(client, "user", { ...filter, status: "urgente" });
  const params = urls[1]!.searchParams;
  expect(params.get("client_id")).toBe("is.null");
  expect(params.get("reseller_id")).toBe("is.null");
  expect(params.getAll("status")).toContain("eq.aguardando_ativacao");
  expect(params.getAll("or")).toHaveLength(2);
  expect(params.get("or")).toContain(
    "and(activation_deadline_override.is.null,activation_deadline.lte.",
  );
  await availableStock(client, "user", { ...filter, status: "ativo" });
  expect(urls[3]!.searchParams.get("order")).toBe("cost_cents.desc.nullslast,iccid.asc,id.asc");
});
