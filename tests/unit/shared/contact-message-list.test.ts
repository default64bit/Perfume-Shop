import { describe, expect, it } from "vitest";
import { buildMessageListUrlQuery, formatSenderPhone, messageListApiQuery, parseMessageListUrl } from "../../../shared/utils/contact-message-list";

const ID = "01a179f1-a9d0-7d7a-ab28-67eaf9975f4e";

describe("parseMessageListUrl", () => {
  it("defaults to New, page 1, no search and nothing open", () => {
    expect(parseMessageListUrl({})).toEqual({ status: "new", page: 1 });
  });

  it("reads status, search, page and message", () => {
    expect(parseMessageListUrl({ status: "handled", q: "  mina ", page: "3", message: ID.toUpperCase() })).toEqual({ status: "handled", q: "mina", page: 3, message: ID });
  });

  it("drops what is not valid", () => {
    expect(parseMessageListUrl({ status: "all", page: "0", message: "nope", q: "   " })).toEqual({ status: "new", page: 1 });
    expect(parseMessageListUrl({ page: "2.5" })).toEqual({ status: "new", page: 1 });
    expect(parseMessageListUrl({ page: "abc" })).toEqual({ status: "new", page: 1 });
  });

  it("takes the first of a repeated value and caps the search at 200 characters", () => {
    expect(parseMessageListUrl({ status: ["handled", "new"] }).status).toBe("handled");
    expect(parseMessageListUrl({ q: "x".repeat(300) }).q).toHaveLength(200);
  });
});

describe("buildMessageListUrlQuery", () => {
  it("writes only what differs from the defaults", () => {
    expect(buildMessageListUrlQuery({ status: "new", page: 1 })).toEqual({});
    expect(buildMessageListUrlQuery({ status: "handled", q: "mina", page: 2, message: ID })).toEqual({ status: "handled", q: "mina", page: "2", message: ID });
  });

  it("round-trips through parse", () => {
    const state = { status: "handled" as const, q: "پیام", page: 4, message: ID };
    expect(parseMessageListUrl(buildMessageListUrlQuery(state))).toEqual(state);
  });
});

describe("messageListApiQuery", () => {
  it("always names the status and leaves the open message out", () => {
    expect(messageListApiQuery({ status: "new", page: 1, message: ID })).toEqual({ status: "new" });
    expect(messageListApiQuery({ status: "handled", q: "a", page: 2, message: ID })).toEqual({ status: "handled", q: "a", page: "2" });
  });
});

describe("formatSenderPhone", () => {
  it("shows a mobile and a landline in the local form and the locale's digits", () => {
    expect(formatSenderPhone("+989125550931", "en")).toBe("0912 555 0931");
    expect(formatSenderPhone("+989125550931", "fa")).toBe("۰۹۱۲ ۵۵۵ ۰۹۳۱");
    expect(formatSenderPhone("+982112345678", "en")).toBe("021 12345678");
    expect(formatSenderPhone("+982112345678", "fa")).toBe("۰۲۱ ۱۲۳۴۵۶۷۸");
  });

  it("shows anything else as stored", () => {
    expect(formatSenderPhone("+441234", "en")).toBe("+441234");
  });
});
