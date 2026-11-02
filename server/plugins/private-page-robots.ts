// Makes a private page's `X-Robots-Tag: noindex` (its route rule: sign-in, profile, cart, checkout, ...) the last
// word on the header. On an indexable site the SEO module writes its own `index, follow` over the rule's value,
// which a development server (where the whole site is `noindex`) never shows.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook("beforeResponse", (event) => {
    const tag = getRouteRules(event).headers?.["x-robots-tag"];
    if (tag) setResponseHeader(event, "x-robots-tag", tag);
  });
});
