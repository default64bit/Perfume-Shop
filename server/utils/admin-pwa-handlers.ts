import { setResponseHeader, type H3Event } from "h3";
import { adminPwaPaths, buildAdminManifest, type AdminPwaLocale } from "../../shared/utils/admin-pwa";

// The manifest and worker answers. The admin gate middleware (30.admin-gate.ts) has already turned every
// signed-out or non-admin request into the plain 404 before these run; they are never in `public/`.
function privateHeaders(event: H3Event, contentType: string): void {
  setResponseHeader(event, "content-type", contentType);
  setResponseHeader(event, "cache-control", "private, no-store");
  setResponseHeader(event, "x-robots-tag", "noindex");
}

export function adminManifestResponse(event: H3Event, locale: AdminPwaLocale): string {
  privateHeaders(event, "application/manifest+json; charset=utf-8");
  return JSON.stringify(buildAdminManifest(locale));
}

export function adminWorkerResponse(event: H3Event, locale: AdminPwaLocale, source: string): string {
  privateHeaders(event, "text/javascript; charset=utf-8");
  setResponseHeader(event, "service-worker-allowed", adminPwaPaths(locale).scope);
  return source;
}
