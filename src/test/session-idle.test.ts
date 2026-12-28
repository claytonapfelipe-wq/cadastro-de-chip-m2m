// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { IDLE_LIMIT, idleExpired, recordInteraction, watchIdle } from "@/lib/session-idle";

beforeEach(() => {
  vi.useFakeTimers();
  recordInteraction();
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

it("encerra após duas horas mesmo com foco e eventos sintéticos", () => {
  const expire = vi.fn();
  const stop = watchIdle(expire);
  vi.advanceTimersByTime(IDLE_LIMIT - 1);
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event("click"));
  expect(expire).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(expire).toHaveBeenCalledOnce();
  stop();
});

it("usa a atividade de outra aba e conserva o prazo ao remontar", () => {
  const expire = vi.fn();
  const stop = watchIdle(expire);
  vi.advanceTimersByTime(60000);
  recordInteraction();
  vi.advanceTimersByTime(IDLE_LIMIT - 60000);
  expect(expire).not.toHaveBeenCalled();
  stop();
  const again = watchIdle(expire);
  vi.advanceTimersByTime(60000);
  expect(expire).toHaveBeenCalledOnce();
  again();
});

it("bloqueia ao acordar de suspensão e libera com novo login", () => {
  const expire = vi.fn();
  const stop = watchIdle(expire);
  vi.setSystemTime(Date.now() + IDLE_LIMIT);
  window.dispatchEvent(new Event("pageshow"));
  expect(expire).toHaveBeenCalledOnce();
  expect(idleExpired()).toBe(true);
  recordInteraction();
  expect(idleExpired()).toBe(false);
  stop();
});
