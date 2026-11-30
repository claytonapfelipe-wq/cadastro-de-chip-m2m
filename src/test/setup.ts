import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// Unit tests must never inherit the real Supabase environment.
// The reserved .invalid domain cannot resolve to a production database.
vi.stubEnv("VITE_SUPABASE_URL", "https://example.invalid");
vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "test-placeholder");
vi.stubEnv("SUPABASE_URL", "https://example.invalid");
vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-placeholder");
vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-placeholder");

Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
