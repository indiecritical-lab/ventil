/**
 * The values written in .env.example. They are public, so a server still using one of them is
 * not protected: the health check flags it. env-example.test.ts keeps this list and the file in step.
 */
export const EXAMPLE_ENV = {
  APP_PASSWORD: "exemple-cheval-agrafe-batterie",
  SESSION_SECRET: "931d58fae2d35e6ddb61ad962d30a27526150951ee0b07b5ea2b553693fac2f9",
  VENTIL_ENCRYPTION_KEY: "39522e94f15f31a1a051c88006f3bbeb4a10f07adedc308fb2119607d6b79cc7",
} as const;

/** Names of the secrets still set to their .env.example value. */
export function exampleSecretsInUse(env: Record<string, string | undefined> = process.env): string[] {
  return (Object.keys(EXAMPLE_ENV) as (keyof typeof EXAMPLE_ENV)[]).filter((k) => env[k]?.trim() === EXAMPLE_ENV[k]);
}
