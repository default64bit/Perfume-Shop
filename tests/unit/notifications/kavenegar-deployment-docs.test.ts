// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SMS_TEMPLATE_CONFIG_KEYS, smsTemplateEnvName } from "../../../shared/constants/notification-catalog";
import { kavenegarTemplateName, smsTemplateRows } from "../../fixtures/sms-template-table";

// The deployment files carry the 18 Kavenegar slots and the Kavenegar variables. These guard the checklist table
// (generated from SMS_TEMPLATES), `.env.example` and both Compose services against drifting from the code.

const checklist = readFileSync("docs/architecture/vps-bootstrap-checklist.md", "utf8");
const envExample = readFileSync(".env.example", "utf8");
const compose = readFileSync("compose.yaml", "utf8");

describe("vps-bootstrap-checklist.md", () => {
  it("lists all 18 template names and texts exactly as generated from the catalog", () => {
    const rows = smsTemplateRows();
    expect(rows).toHaveLength(18);
    for (const row of rows) expect(checklist, row).toContain(row);
  });

  it("uses names Kavenegar accepts: English letters only, and %token placeholders", () => {
    for (const key of SMS_TEMPLATE_CONFIG_KEYS) for (const locale of ["fa", "en"] as const) expect(kavenegarTemplateName(key, locale)).toMatch(/^[A-Za-z]+$/);
    expect(smsTemplateRows().join("\n")).not.toMatch(/\{\d\}/);
  });

  it("has the template and allowlist steps, each with a Verify line", () => {
    const section = checklist.slice(checklist.indexOf("## 8a."), checklist.indexOf("## 9."));
    expect(section).toContain("213.176.28.179");
    expect(section.match(/\*\*Verify:\*\*/g)?.length).toBeGreaterThanOrEqual(4);
  });
});

describe("deployment variables", () => {
  const names = ["NUXT_KAVENEGAR_API_KEY", "NUXT_KAVENEGAR_TIMEOUT_MS", ...SMS_TEMPLATE_CONFIG_KEYS.flatMap((key) => (["fa", "en"] as const).map((locale) => smsTemplateEnvName(key, locale)))];

  it(".env.example lists them with placeholders only", () => {
    for (const name of names) expect(envExample, name).toMatch(new RegExp(`^${name}=`, "m"));
    expect(envExample).toMatch(/^NUXT_KAVENEGAR_API_KEY=$/m);
  });

  it("compose.yaml passes them to both the app and the notification worker", () => {
    for (const name of names) expect(compose.split(`      ${name}:`).length - 1, name).toBe(2);
  });
});
