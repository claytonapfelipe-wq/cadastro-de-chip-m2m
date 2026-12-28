import { z } from "zod";

export function deviceType(ua: string) {
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /CrOS/.test(ua)
          ? "ChromeOS"
          : /Mac OS/.test(ua)
            ? "macOS"
            : /Linux/.test(ua)
              ? "Linux"
              : "Sistema desconhecido";
  const kind =
    /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))
      ? "Tablet"
      : /Mobile|iPhone|iPod|Android/.test(ua)
        ? "Celular"
        : "Computador";
  const browser = /Edg(A|iOS)?\//.test(ua)
    ? "Edge"
    : /SamsungBrowser/.test(ua)
      ? "Samsung Internet"
      : /OPR\//.test(ua)
        ? "Opera"
        : /Firefox|FxiOS/.test(ua)
          ? "Firefox"
          : /Chrome|CriOS/.test(ua)
            ? "Chrome"
            : /Safari/.test(ua)
              ? "Safari"
              : "Outro navegador";
  return [kind, os, browser].join(" · ");
}
export function deviceMeta(headers: Headers) {
  const ip = (
    headers.get("cf-connecting-ip") ||
    headers.get("x-forwarded-for")?.split(",")[0] ||
    ""
  ).trim();
  const place = [
    headers.get("cf-ipcity"),
    headers.get("cf-region-code"),
    headers.get("cf-ipcountry"),
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 100);
  return {
    agent: deviceType(headers.get("user-agent") || ""),
    ip: z.union([z.ipv4(), z.ipv6()]).safeParse(ip).success ? ip : "Indisponível",
    place,
  };
}
export const deviceCommand = z.object({
  op: z.enum(["allow", "block", "disconnect", "remove"]),
  target: z.string().uuid(),
});
export type Command = z.infer<typeof deviceCommand>;
type Meta = { agent?: string; ip?: string; place?: string; admin?: string };
export type Device = {
  id: string;
  name: string;
  label: string;
  state: "allowed" | "blocked" | "pending";
  meta: Meta;
  current: boolean;
  connected: boolean;
  sessions: number;
  requested: string;
  login: string | null;
};
export type DeviceReport = {
  devices: Device[];
  history: {
    id: number;
    event: string;
    full_name: string;
    label: string | null;
    meta: Meta;
    happened_at: string;
  }[];
};
