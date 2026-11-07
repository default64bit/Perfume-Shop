import { registerLifecycle } from "./lifecycle";
import type { WorkerModule, WorkerScopeLike } from "./scope";

// The worker entry stays thin: each module registers its own listeners. Push and notification click (#440) add a
// module to this list. Never add a `fetch` listener or touch Cache Storage (a test on the built file enforces it).
const modules: WorkerModule[] = [registerLifecycle];

for (const register of modules) register(self as unknown as WorkerScopeLike);
