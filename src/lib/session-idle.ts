// All tabs sharing this browser's Supabase session share its idle deadline.
export const IDLE_LIMIT = 2 * 60 * 60 * 1000;
const key = "carblock:last-interaction";
let fallback = 0;

export function recordInteraction() {
  fallback = Date.now();
  try {
    localStorage.setItem(key, String(fallback));
  } catch {
    // Embedded previews may block storage. Keep the current tab protected.
  }
}

function lastInteraction() {
  try {
    return Number(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}

export function idleExpired() {
  const last = lastInteraction();
  // Start the timer once for sessions created before this feature.
  if (!last) recordInteraction();
  return last > 0 && (Date.now() - last >= IDLE_LIMIT || last > Date.now());
}

export function watchIdle(expire: () => void) {
  let timer: number;
  let stopped = false;
  function check() {
    if (stopped) return;
    window.clearTimeout(timer);
    if (idleExpired()) {
      stopped = true;
      expire();
      return;
    }
    timer = window.setTimeout(check, Math.max(1, lastInteraction() + IDLE_LIMIT - Date.now()));
  }
  function interact(event: Event) {
    if (stopped || !event.isTrusted || document.hidden) return;
    if (idleExpired()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      check();
      return;
    }
    if (event.type !== "pointermove" || Date.now() - lastInteraction() >= 1000) recordInteraction();
  }
  const events = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "input", "click"];
  for (const type of events) window.addEventListener(type, interact, true);
  window.addEventListener("focus", check);
  window.addEventListener("pageshow", check);
  document.addEventListener("visibilitychange", check);
  check();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    for (const type of events) window.removeEventListener(type, interact, true);
    window.removeEventListener("focus", check);
    window.removeEventListener("pageshow", check);
    document.removeEventListener("visibilitychange", check);
  };
}
