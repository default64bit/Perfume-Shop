import { newContactFormToken } from "../../../../services/contact-messages.service";

// A signed single-use form token for the Contact page. Public, `private, no-store` (it is not on the cache
// allowlist) and never part of any cached HTML: the page asks for it on the client after it has loaded.
export default defineEventHandler((event) => newContactFormToken({ now: () => new Date(), secret: useRuntimeConfig(event).ipHashSecret }));
