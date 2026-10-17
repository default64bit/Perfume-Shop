const healthUrl = process.env.APP_HEALTH_URL || `http://127.0.0.1:${process.env.APP_HOST_PORT || "3000"}/api/health/live`;
const readyUrl = process.env.APP_READY_URL || `http://127.0.0.1:${process.env.APP_HOST_PORT || "3000"}/api/health/ready`;
const siteUrl = process.env.VERIFY_SITE_URL || process.env.NUXT_PUBLIC_SITE_URL;

if (!siteUrl) {
  console.error("NUXT_PUBLIC_SITE_URL must be configured before deployment verification.");
  process.exit(1);
}

async function checkUrl(name, rawUrl, attempts = 20) {
  const url = new URL(rawUrl);
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(5_000),
        headers: { "user-agent": "perfume-shop-deploy-check/1.0" },
      });
      if (response.ok) {
        console.log(`${name}: OK (${response.status})`);
        return;
      }
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, Math.min(1_000 + attempt * 250, 4_000)));
  }
  console.error(`${name}: FAILED (${url.origin}${url.pathname}): ${lastError instanceof Error ? lastError.message : String(lastError)}`);
  process.exitCode = 1;
}

await checkUrl("Application liveness", healthUrl);
await checkUrl("Application readiness (database + storage)", readyUrl);
await checkUrl("Public storefront", siteUrl);
if (process.exitCode) {
  console.error("Deployment verification failed. Inspect Compose logs and health state before declaring release successful.");
} else {
  console.log("Deployment smoke checks passed. These checks do not replace payment/auth end-to-end tests.");
}
