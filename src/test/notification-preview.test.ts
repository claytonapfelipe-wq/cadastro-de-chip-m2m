import { expect, it } from "vitest";
import { isNotificationPreview } from "@/lib/notification-preview";

const preview = "https://id-preview--15f586e2-c516-4ebc-8d29-a9df6e59be08.lovable.app";
it.each([
  [preview, true, false, false, true],
  [preview, false, false, false, false],
  [preview, true, true, false, false],
  [preview + ".example.org", true, false, false, false],
  ["https://id-preview--outro.lovable.app", true, false, false, false],
  ["https://chipcarblock.com.br/?preview=true", true, false, true, false],
  ["https://chipcarblock.com.br", false, false, false, false],
  ["https://chipcarblock.com.br", false, true, false, false],
  ["http://localhost:5173", false, false, true, true],
  ["http://127.0.0.1:5173", false, false, true, true],
  ["http://localhost:5173", false, false, false, false],
  ["http://localhost:5173", false, true, true, false],
] as const)(
  "origem %s, incorporado %s, PWA %s, desenvolvimento %s",
  (url, frame, pwa, dev, allowed) => {
    expect(isNotificationPreview(new URL(url), frame, pwa, dev)).toBe(allowed);
  },
);
