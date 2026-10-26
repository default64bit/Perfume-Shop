// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AdminAuditListItem } from "~~/shared/schemas/admin-audit-log";
import { auditActorName, groupAuditByDay, tehranDayKey } from "~~/shared/utils/audit-feed";

const item = (id: string, createdAt: string): AdminAuditListItem => ({ id, createdAt, action: "product.update", outcome: "success", reason: null, actor: null, entityType: "perfume", entityId: null, changeCount: 0, facts: null, target: null, link: null });

describe("audit feed helpers", () => {
  it("cuts days at Tehran midnight, not UTC", () => {
    // 23:50 Tehran on 24 Oct (20:20 UTC) and 00:10 Tehran on 25 Oct (20:40 UTC) share a UTC date.
    expect(tehranDayKey("2026-10-24T20:20:00.000Z")).toBe("2026-10-24");
    expect(tehranDayKey("2026-10-24T20:40:00.000Z")).toBe("2026-10-25");
  });

  it("groups newest-first events into day sections, newest day first", () => {
    const days = groupAuditByDay([item("c", "2026-10-24T20:40:00.000Z"), item("b", "2026-10-24T20:20:00.000Z"), item("a", "2026-10-24T08:00:00.000Z")]);
    expect(days.map((day) => [day.day, day.items.map((entry) => entry.id)])).toEqual([["2026-10-25", ["c"]], ["2026-10-24", ["b", "a"]]]);
  });

  it("names the actor by name, else by local phone, else as the system", () => {
    expect(auditActorName({ id: "1", givenName: "Sara", familyName: "Ahmadi", phoneE164: "+989121234567" })).toEqual({ kind: "name", text: "Sara Ahmadi" });
    expect(auditActorName({ id: "1", givenName: null, familyName: "  ", phoneE164: "+989121234567" })).toEqual({ kind: "phone", text: "09121234567" });
    expect(auditActorName(null)).toEqual({ kind: "system" });
  });
});
