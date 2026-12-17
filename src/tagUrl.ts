function normalizeTrailingSlash(url: string): string {
  return url.endsWith("/") ? url : `${url}/`;
}

export function isPrivatePreviewHost(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  return /^(localhost|127\.0\.0\.1)$/i.test(host);
}

export function getPublicAppBaseUrl(): string {
  const configured = import.meta.env.VITE_PUBLIC_APP_URL?.trim();
  if (configured) return normalizeTrailingSlash(configured);
  const base = import.meta.env.BASE_URL || "/";
  if (typeof window === "undefined") {
    return normalizeTrailingSlash(base);
  }
  return `${window.location.origin}${normalizeTrailingSlash(base)}`;
}

export function buildPublicTagUrl(tagId: string): string {
  return `${getPublicAppBaseUrl()}?tag=${encodeURIComponent(tagId)}`;
}
