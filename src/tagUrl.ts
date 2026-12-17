const DEFAULT_PUBLIC_APP_URL = "https://mariamsajaia1521.github.io/abbbyyy/";

function normalizeTrailingSlash(url: string): string {
  return url.endsWith("/") ? url : `${url}/`;
}

export function isPrivatePreviewHost(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  return /^(localhost|127\.0\.0\.1)$/i.test(host) || /\.run\.app$/i.test(host);
}

export function getPublicAppBaseUrl(): string {
  const configured = import.meta.env.VITE_PUBLIC_APP_URL?.trim();
  if (configured) return normalizeTrailingSlash(configured);
  if (typeof window === "undefined" || isPrivatePreviewHost()) {
    return DEFAULT_PUBLIC_APP_URL;
  }
  const base = import.meta.env.BASE_URL || "/";
  return `${window.location.origin}${normalizeTrailingSlash(base)}`;
}

export function buildPublicTagUrl(tagId: string): string {
  return `${getPublicAppBaseUrl()}?tag=${encodeURIComponent(tagId)}`;
}
