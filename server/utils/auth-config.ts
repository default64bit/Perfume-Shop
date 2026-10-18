/**
 * The one startup boolean that decides whether `otp/request` may return the code
 * (`testCode`): only the mock SMS adapter in `local` or `test`. Staging with the mock adapter,
 * and every other combination, exposes nothing. No other code decides.
 */
export function exposeTestCode(appEnv: string | undefined, smsProvider: string | undefined): boolean {
  return (smsProvider ?? "").trim() === "mock" && (appEnv === "local" || appEnv === "test");
}
