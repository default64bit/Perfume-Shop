import { createMockGatewayHandlers } from "../payments/mock-gateway";
import { sharedMockGatewayState } from "../payments/mock-provider";

/** The production wiring of the dev-only mock gateway: the process-wide scripted state and the runtime config. */
export const mockGatewayHandlers = createMockGatewayHandlers({
  state: sharedMockGatewayState,
  appEnv: () => useRuntimeConfig().appEnv,
  siteUrl: () => useRuntimeConfig().public.siteUrl,
});
