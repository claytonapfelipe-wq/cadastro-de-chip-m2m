import { expect, it, vi } from "vitest";
import { notificationTTL } from "../lib/notification-hours";
import { handle } from "../../supabase/functions/reminder-push/handle";

it.each([
  ["2026-12-28T11:59:59Z", 0],
  ["2026-12-28T12:00:00Z", 300],
  ["2026-12-28T15:30:00Z", 300],
  ["2026-12-28T16:30:00Z", 300],
  ["2026-12-28T20:59:00Z", 59],
  ["2026-12-28T21:00:00Z", 0],
  ["2026-12-26T15:00:00Z", 0],
  ["2026-12-27T15:00:00Z", 0],
  ["2026-12-25T15:00:00Z", 0],
  ["2027-02-11T15:00:00Z", 0],
  ["2027-03-26T15:00:00Z", 0],
  ["2027-02-12T12:00:00Z", 300],
])("janela de São Paulo em %s", (instant, expected) => {
  expect(notificationTTL(new Date(instant))).toBe(expected);
});
it("fora da janela não autentica no Firebase nem reserva pendências", async () => {
  const send = vi.fn().mockResolvedValue(Response.json(true));
  const req = new Request("https://local.invalid", {
    method: "POST",
    body: JSON.stringify({ ticket: "00000000-0000-4000-8000-000000000001" }),
  });
  const res = await handle(
    req,
    () => "mock",
    send,
    () => new Date("2027-02-11T15:00:00Z"),
  );
  expect(await res.json()).toEqual({ adiados: true });
  expect(send).toHaveBeenCalledTimes(1);
});
