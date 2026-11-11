import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CHART_CHUNK_BUDGET_BYTES, gzipBytes } from "./analytics-perf-lib";

// The chart chunk budget (`.specs/admin-analytics/spec.md` "Performance"; GitHub #380): Chart.js, vue-chartjs and our helpers load as one lazy
// chunk of at most 75 KB gzip. Run after `pnpm build`. Chart.js tags its canvases, datasets and charts with `_chartjs`, which minifiers keep,
// so every client file that contains it is a chart file; none of them may be the entry or be shared with the pages that draw no chart.
//
//   pnpm build && pnpm perf:chart-chunk

const root = process.argv[2] ?? ".output/public/_nuxt";
// A release build nests bundles under /_nuxt/<commit sha>/ (clientBuildAssetsDir). A local build does not.
const entries = readdirSync(root, { withFileTypes: true });
const nested = entries.find((entry) => entry.isDirectory() && /^[0-9a-f]{40}$/.test(entry.name));
const dir = entries.some((entry) => entry.isFile() && entry.name.endsWith(".js")) || !nested ? root : join(root, nested.name);
const MARKER = "_chartjs";
const files = readdirSync(dir).filter((name) => name.endsWith(".js"));
const contents = new Map(files.map((name) => [name, readFileSync(join(dir, name))]));
const chartFiles = files.filter((name) => contents.get(name)!.includes(MARKER));
if (chartFiles.length === 0) {
  console.error(`No client file under ${dir} contains Chart.js; build first (pnpm build).`);
  process.exit(2);
}

const gzipOf = (name: string) => gzipBytes(contents.get(name)!);
const total = chartFiles.reduce((sum, name) => sum + gzipOf(name), 0);
for (const name of chartFiles) console.log(`${name.padEnd(48)} ${(contents.get(name)!.length / 1024).toFixed(1).padStart(8)} KB raw ${(gzipOf(name) / 1024).toFixed(1).padStart(7)} KB gzip`);
console.log(`\nChart files: ${chartFiles.length}, ${(total / 1024).toFixed(1)} KB gzip in total. Budget ${(CHART_CHUNK_BUDGET_BYTES / 1024).toFixed(0)} KB.`);

// A chunk that every page loads is not lazy: the entry must not carry Chart.js.
const entries = files.filter((name) => /^entry[.-]/.test(name));
const eager = entries.filter((name) => chartFiles.includes(name));
if (eager.length > 0) {
  console.error(`Chart.js is inside the entry chunk (${eager.join(", ")}); it must load lazily.`);
  process.exit(1);
}
process.exit(total <= CHART_CHUNK_BUDGET_BYTES ? 0 : 1);
