import { it, expect, vi } from "vitest";
import { advance, changeSchema, summarizeDisputes, type Snapshot } from "@/lib/disputes";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { saveDispute, disputeHistory } from "@/lib/api/disputes.server";
const id = "774e297b-26bb-4abf-9901-2b8eea662ffe";
const initial: Snapshot = {
  supplier: id,
  month: "2026-02",
  review: 4,
  amount: 1200,
  credit: 0,
  refund: 0,
  closed: false,
  revision: 1,
  due: "2026-03-10",
  actor: "Ana",
  reference: "A",
  note: "Em análise",
};
const update = {
  kind: "update" as const,
  id,
  revision: 1,
  credit: 300,
  refund: 200,
  close: false,
  due: initial.due,
  note: "Protocolo 1",
};
it("acompanha recebimentos parciais, prazo e encerramento sem somar o saldo negado", () => {
  const next = advance(initial, update, "Bia");
  expect(next.actor).toBe("Bia");
  expect(summarizeDisputes([next], "2026-03-10")).toMatchObject({ overdue: 0, pending: 700 });
  expect(summarizeDisputes([next], "2026-03-11").overdue).toBe(1);
  const closed = advance(next, { ...update, revision: 2, close: true }, "Ana");
  expect(summarizeDisputes([closed], "2026-03-11")).toEqual({
    overdue: 0,
    pending: 0,
    credit: 600,
    refund: 400,
    unrecovered: 200,
  });
});
it("bloqueia alterações concorrentes, excesso e novas entradas após liquidação", () => {
  const done = advance(initial, { ...update, credit: 1000 }, "Ana");
  expect(done.closed).toBe(true);
  expect(() => advance(done, { ...update, revision: 2 }, "B")).toThrow();
  expect(() => advance(initial, { ...update, revision: 3 }, "B")).toThrow();
  expect(() => advance(initial, { ...update, credit: 1001 }, "B")).toThrow();
  expect(changeSchema.safeParse({ ...update, refund: -1 }).success).toBe(false);
  expect(changeSchema.safeParse({ ...update, due: "2026-02-30" }).success).toBe(false);
});
it("usa o responsável autenticado e consolida somente o último saldo", async () => {
  const review = { module: "faturas", supplier: id, month: "2026-02", count: 2, flagged: 1 };
  let allowed = false;
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("is_active_admin")) return Response.json(allowed);
    if (url.pathname.endsWith("user_roles")) return Response.json([{ user_id: id }]);
    if (url.pathname.endsWith("profiles"))
      return Response.json(
        url.searchParams.has("active") ? [{ id, full_name: "Ana" }] : { full_name: "Ana" },
      );
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      expect(body.actor_id).toBe(id);
      expect(body.after_data).toMatchObject({
        supplier: id,
        actor: "Ana",
        owner: { id, name: "Ana" },
        revision: 1,
        month: "2026-02",
      });
      return new Response(null, { status: 201 });
    }
    if (url.searchParams.get("id") === "eq.4") return Response.json({ after_data: review });
    return Response.json(
      url.searchParams.get("id") === "gt.0"
        ? [
            { id: 4, entity_type: "exportacao", after_data: review },
            ...[initial, advance(initial, update, "Bia")].map((event, i) => ({
              id: i + 5,
              entity_type: "contestacao_fatura",
              entity_id: id,
              after_data: event,
            })),
          ]
        : [],
    );
  });
  const db = createClient<Database>("https://example.test", "test", {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const opening = {
    kind: "open" as const,
    review: 4,
    note: "Aberta",
    due: initial.due,
    reference: "123",
    amount: 1200,
  };
  await expect(saveDispute(db, db, id, opening)).rejects.toThrow(/administradores/);
  await expect(disputeHistory(db, db, id)).rejects.toThrow(/administradores/);
  expect(fetch).toHaveBeenCalledTimes(2);
  allowed = true;
  await saveDispute(db, db, id, opening);
  expect(changeSchema.safeParse({ ...opening, ownerId: "admin" }).success).toBe(false);
  const history = await disputeHistory(db, db, id);
  expect(history.reviews).toHaveLength(1);
  expect(history.cases).toHaveLength(1);
  expect(history.cases[0]?.current.actor).toBe("Bia");
  expect(history.cases[0]?.history).toHaveLength(2);
});
it("atribui a outro administrador ativo sem trocar o autor e rejeita o inativo", async () => {
  const target = "8cce52f8-411c-48d8-841a-d135a545d13d";
  let active = false;
  const writes: unknown[] = [];
  const db = createClient<Database>("https://example.test", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("is_active_admin"))
          return Response.json(JSON.parse(String(init?.body))._user_id === id || active);
        if (url.pathname.endsWith("profiles"))
          return Response.json({
            full_name: url.searchParams.get("id") === "eq." + id ? "Ana" : "Bia",
          });
        if (init?.method === "POST") {
          writes.push(JSON.parse(String(init.body)));
          return new Response(null, { status: 201 });
        }
        return Response.json({ after_data: initial });
      },
    },
  });
  const change = { ...update, ownerId: target };
  await expect(saveDispute(db, db, id, change)).rejects.toThrow(/administrador ativo/);
  expect(writes).toHaveLength(0);
  active = true;
  await saveDispute(db, db, id, change);
  expect(writes[0]).toMatchObject({
    actor_id: id,
    after_data: { actor: "Ana", owner: { id: target, name: "Bia" }, revision: 2 },
  });
});
