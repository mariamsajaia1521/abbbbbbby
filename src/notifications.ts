import { buildPublicTagUrl } from "./tagUrl";
import type { SosAlert } from "./types";

const SEEN_STORAGE_PREFIX = "petlog:seen_sos:";
const PUSHED_STORAGE_PREFIX = "petlog:pushed_sos:";

export function sosAlertKey(alert: Pick<SosAlert, "id" | "lost_since">): string {
  return `${alert.id}:${alert.lost_since}`;
}

function readStoredSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((item): item is string => typeof item === "string"),
    );
  } catch {
    return new Set();
  }
}

function writeStoredSet(key: string, values: Set<string>): void {
  try {
    const trimmed = Array.from(values).slice(-100);
    localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadSeenSosKeys(uid: string): Set<string> {
  return readStoredSet(`${SEEN_STORAGE_PREFIX}${uid}`);
}

export function markSosAlertsSeen(uid: string, alerts: SosAlert[]): Set<string> {
  const seen = loadSeenSosKeys(uid);
  for (const alert of alerts) {
    seen.add(sosAlertKey(alert));
  }
  writeStoredSet(`${SEEN_STORAGE_PREFIX}${uid}`, seen);
  return seen;
}

export function loadPushedSosKeys(uid: string): Set<string> {
  return readStoredSet(`${PUSHED_STORAGE_PREFIX}${uid}`);
}

export function markSosAlertsPushed(uid: string, keys: string[]): Set<string> {
  const pushed = loadPushedSosKeys(uid);
  for (const key of keys) {
    pushed.add(key);
  }
  writeStoredSet(`${PUSHED_STORAGE_PREFIX}${uid}`, pushed);
  return pushed;
}

export type BrowserNotificationState =
  | "unsupported"
  | "default"
  | "granted"
  | "denied";

export function getBrowserNotificationState(): BrowserNotificationState {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  return Notification.permission;
}

export async function ensureNotifyWorkerRegistered(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    const base = import.meta.env.BASE_URL || "/";
    const normalized = base.endsWith("/") ? base : `${base}/`;
    const workerUrl = `${normalized}petlog-notify-worker.js`;
    const registration = await navigator.serviceWorker.register(workerUrl, {
      scope: normalized,
    });
    return registration;
  } catch {
    return null;
  }
}

export async function requestBrowserNotifications(): Promise<BrowserNotificationState> {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  const permission = await Notification.requestPermission();
  if (permission === "granted") {
    await ensureNotifyWorkerRegistered();
  }
  return permission;
}

export async function sendSosSystemNotification(
  alert: SosAlert,
): Promise<void> {
  if (
    typeof window === "undefined" ||
    typeof Notification === "undefined" ||
    Notification.permission !== "granted"
  ) {
    return;
  }

  const title = `SOS · დაკარგულია ${alert.pet_name}!`;
  const details = [
    `${alert.breed} (${alert.species === "dog" ? "ძაღლი" : "კატა"})`,
    alert.city,
    `ტელ: ${alert.contact_phone}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const targetUrl = buildPublicTagUrl(alert.tag_id);
  const icon = `${import.meta.env.BASE_URL || "/"}app-logo.png`;

  try {
    let registration =
      (await ensureNotifyWorkerRegistered()) ||
      (await navigator.serviceWorker?.getRegistration?.().catch(() => null));
    if (registration && !registration.active && navigator.serviceWorker?.ready) {
      const readyReg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
      ]);
      if (readyReg) registration = readyReg;
    }
    if (
      registration &&
      registration.active &&
      typeof registration.showNotification === "function"
    ) {
      await registration.showNotification(title, {
        body: details,
        icon,
        badge: icon,
        tag: `sos-${alert.tag_id}`,
        renotify: true,
        requireInteraction: true,
        data: { url: targetUrl, tagId: alert.tag_id },
      } as NotificationOptions);
      return;
    }
  } catch {
    // Fall back to direct Notification constructor
  }

  try {
    const notification = new Notification(title, {
      body: details,
      icon,
      tag: `sos-${alert.tag_id}`,
    });
    notification.onclick = () => {
      window.focus();
      window.location.href = targetUrl;
    };
  } catch {
    // Ignore when Notification constructor is restricted (e.g. mobile webview)
  }
}
