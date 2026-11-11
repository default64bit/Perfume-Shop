/**
 * Directory Nuxt emits client bundles into (deployment spec "Dockerfile").
 *
 * Nitro answers `/_nuxt/**` with `Cache-Control: public, max-age=31536000, immutable`.
 * Vite hashes a chunk before it writes `__vite__mapDeps`, so two commits can emit the same
 * filename with different bytes. A browser that cached the old body then fails the SRI check
 * and Nuxt shows that as a 500. A per-commit directory makes the URL change on every release.
 * Local and dev builds have no commit SHA and keep `/_nuxt/`.
 */

const COMMIT_SHA = /^[0-9a-f]{40}$/;

export function clientBuildAssetsDir(commitSha: string | undefined): string {
  return commitSha && COMMIT_SHA.test(commitSha) ? `/_nuxt/${commitSha}/` : "/_nuxt/";
}
