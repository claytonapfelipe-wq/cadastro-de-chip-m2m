const projectPreview = "https://id-preview--15f586e2-c516-4ebc-8d29-a9df6e59be08.lovable.app";

export function isNotificationPreview(
  location: Pick<Location, "origin" | "hostname">,
  embedded: boolean,
  standalone: boolean,
  localDev: boolean,
) {
  if (standalone) return false;
  if (embedded && location.origin === projectPreview) return true;
  return localDev && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
}

export function notificationPreview() {
  return isNotificationPreview(
    window.location,
    window.self !== window.top,
    !!(navigator as Navigator & { standalone?: boolean }).standalone ||
      window.matchMedia?.("(display-mode: standalone)").matches === true,
    import.meta.env.DEV && import.meta.env.MODE === "development",
  );
}
