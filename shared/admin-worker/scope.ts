/** The slice of a service worker global the worker modules touch; keeps them pure and testable without a DOM. */
export interface WorkerEventLike {
  waitUntil(promise: Promise<unknown>): void;
}

export interface WorkerScopeLike {
  addEventListener(type: string, listener: (event: WorkerEventLike) => void): void;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
}

/** A worker module: registers its own listeners on the scope. The entry lists them; #440 adds push and click. */
export type WorkerModule = (scope: WorkerScopeLike) => void;
