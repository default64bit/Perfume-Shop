// @vitest-environment node
import { describe, expect, it } from "vitest";
import { richTextToPlain, sanitizeRichText } from "../../../server/utils/sanitize-rich-text";
import { isAllowedLinkUrl } from "../../../shared/utils/rich-text-link";

// ADR-0028: the sanitizer is the trust boundary of About (and later policy) bodies. Ordinary editor output must pass
// unchanged; anything else must change, so the save is rejected as `unsupported_content`.

const link = (href: string, text = "site") => `<a href="${href}" rel="noopener noreferrer">${text}</a>`;

describe("ordinary editor output", () => {
  const cases: Record<string, string> = {
    "headings and paragraphs": "<h2>Our story</h2><p>We blend scents.</p><h3>Craft</h3><p>By hand.</p>",
    "bulleted list": "<ul><li><p>One</p></li><li><p>Two</p></li></ul>",
    "numbered list": "<ol><li><p>First</p></li><li><p>Second</p></li></ol>",
    "https link": `<p>Visit ${link("https://example.com/a?b=1&amp;c=2")} today</p>`,
    "mailto and tel links": `<p>${link("mailto:hello@example.com", "mail")} ${link("tel:+982112345678", "call")}</p>`,
    "an empty paragraph": "<p></p>",
    "Persian text with ZWNJ": "<h2>داستان ما</h2><p>می‌سازیم عطرهایی که می‌مانند.</p><ol><li><p>یک</p></li></ol>",
    "escaped markup characters": "<p>5 &lt; 6 &amp; 7 &gt; 3</p>",
    "quotes in text": '<p>She said "hello" and it\'s fine</p>',
    "non-breaking space": "<p>a&nbsp;b</p>",
    "nested list": "<ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul>",
  };
  for (const [name, html] of Object.entries(cases)) {
    it(`passes ${name} unchanged`, () => {
      const result = sanitizeRichText(html);
      expect(result.changed).toBe(false);
    });
  }

  it("ignores whitespace between blocks and trims the ends", () => {
    const result = sanitizeRichText("  <h2>Title</h2>\n  <p>Body</p>\n");
    expect(result.changed).toBe(false);
    expect(result.html).toBe("<h2>Title</h2>\n  <p>Body</p>");
  });

  it("adds the fixed rel to a bare link and does not count it as a change", () => {
    const result = sanitizeRichText('<p><a href="https://example.com">x</a></p>');
    expect(result.changed).toBe(false);
    expect(result.html).toBe(`<p>${link("https://example.com", "x")}</p>`);
  });

  it("is idempotent", () => {
    const once = sanitizeRichText(`<h2>T</h2><p>a ${link("https://example.com")} b</p>`).html;
    const twice = sanitizeRichText(once);
    expect(twice.html).toBe(once);
    expect(twice.changed).toBe(false);
  });
});

describe("hostile or unsupported input is changed", () => {
  const corpus: Record<string, string> = {
    "a script element": "<p>a</p><script>alert(1)</script>",
    "an inline script in a paragraph": "<p>a<script>alert(1)</script>b</p>",
    "an event handler": '<p onclick="alert(1)">a</p>',
    "an image with onerror": "<p><img src=x onerror=alert(1)></p>",
    "a javascript link": '<p><a href="javascript:alert(1)">x</a></p>',
    "a mixed-case javascript link": '<p><a href="JaVaScRiPt:alert(1)">x</a></p>',
    "a javascript link with a tab inside": '<p><a href="java\tscript:alert(1)">x</a></p>',
    "a javascript link with an entity": '<p><a href="&#106;avascript:alert(1)">x</a></p>',
    "a data link": '<p><a href="data:text/html;base64,PHNjcmlwdD4=">x</a></p>',
    "a vbscript link": '<p><a href="vbscript:msgbox(1)">x</a></p>',
    "a protocol-relative link": '<p><a href="//evil.example/x">x</a></p>',
    "a relative link": '<p><a href="/about">x</a></p>',
    "a relative path link": '<p><a href="page.html">x</a></p>',
    "an anchor link": '<p><a href="#top">x</a></p>',
    "a link without href": "<p><a>x</a></p>",
    "an https link without a host": '<p><a href="https://">x</a></p>',
    "a target attribute": '<p><a href="https://example.com" target="_blank">x</a></p>',
    "an unexpected rel": '<p><a href="https://example.com" rel="nofollow">x</a></p>',
    "a style attribute": '<p style="color:red">x</p>',
    "a style element": "<style>body{display:none}</style><p>x</p>",
    "an iframe": '<iframe src="https://example.com"></iframe>',
    "an svg": "<svg onload=alert(1)></svg>",
    "an object": '<object data="x"></object>',
    "a form": '<form action="/x"><input></form>',
    "a textarea": "<textarea>x</textarea>",
    "a noscript": "<noscript><p>x</p></noscript>",
    "an xmp": "<xmp><p>x</p></xmp>",
    "an h1": "<h1>Title</h1>",
    "an h4": "<h4>Small</h4>",
    "bold": "<p><strong>x</strong></p>",
    "italic": "<p><em>x</em></p>",
    "a line break": "<p>a<br>b</p>",
    "an image": '<p><img src="https://example.com/a.png"></p>',
    "a div": "<div>x</div>",
    "a span": "<p><span>x</span></p>",
    "a table": "<table><tr><td>x</td></tr></table>",
    "an html comment": "<p>a</p><!-- hidden -->",
    "a conditional comment": "<!--[if IE]><script>alert(1)</script><![endif]-->",
    "an id attribute": '<h2 id="x">T</h2>',
    "a class attribute": '<p class="lead">x</p>',
    "a data attribute": '<p data-x="1">x</p>',
    "malformed nested markup": "<p><a href=\"https://example.com\"><p>x</a></p>",
    "an unclosed script": "<p>x</p><script>alert(1)",
    "a script inside a heading": "<h2><script>alert(1)</script>Title</h2>",
    "a broken tag opener": '<p>x</p><scr<script>ipt>alert(1)</scr</script>ipt>',
    "markup in an attribute": '<p><a href="https://example.com" title="<script>alert(1)</script>">x</a></p>',
    "a CDATA section": "<p>a</p><![CDATA[<script>alert(1)</script>]]>",
    "an embedded math element": "<math><mi xlink:href=javascript:alert(1)>x</mi></math>",
  };
  for (const [name, html] of Object.entries(corpus)) {
    it(`rejects ${name}`, () => {
      const result = sanitizeRichText(html);
      expect(result.changed, result.html).toBe(true);
    });
  }

  it("never lets a dangerous construct into the stored html", () => {
    for (const [name, html] of Object.entries(corpus)) {
      const stored = sanitizeRichText(html).html;
      expect(stored, name).not.toMatch(/<script|<style|<iframe|<svg|<img|<form|<object|<textarea|onerror|onclick|onload|javascript:|data:|vbscript:|style=|href="\/|href="#|href="[^h"mt]/i);
    }
  });
});

describe("plain text of a body", () => {
  it("returns only the visible text", () => {
    expect(richTextToPlain("<h2>A</h2><p>b &amp; c</p>")).toBe("Ab &amp; c");
    expect(richTextToPlain("<p></p>")).toBe("");
    expect(richTextToPlain("<p>&nbsp;</p>")).toBe("");
  });
});

describe("the link policy", () => {
  it("allows https, http with a host, mailto and tel", () => {
    for (const url of ["https://example.com", "http://example.com/a?b=1#c", "mailto:a@b.co", "tel:+982112345678", " https://example.com "]) {
      expect(isAllowedLinkUrl(url), url).toBe(true);
    }
  });

  it("refuses every other form", () => {
    for (const url of ["", "javascript:alert(1)", "data:text/html,x", "//example.com", "/about", "about", "#top", "ftp://example.com", "https://", "https:example.com", "mailto:", "tel:", "https://exa mple.com", "HTTPS://"]) {
      expect(isAllowedLinkUrl(url), url).toBe(false);
    }
  });
});
