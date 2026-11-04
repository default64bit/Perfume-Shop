// Kavenegar `verify/lookup.json` responses in the shape its REST documentation shows. Contract tests replay these
// through an injected fetch: CI never calls the live API. The messages are Kavenegar's own text and must never reach
// a log, an error or an outbox row.

export interface RecordedResponse {
  status: number;
  body: string;
}

export const kavenegarAccepted: RecordedResponse = {
  status: 200,
  body: JSON.stringify({
    return: { status: 200, message: "تایید شد" },
    entries: [{ messageid: 8792343, message: "سفارش ثبت شد", status: 5, statustext: "ارسال به مخابرات", sender: "2000500666", receptor: "09121234567", date: 1356619709, cost: 120 }],
  }),
};

/** Kavenegar answers an error with the same code in the HTTP status and in `return.status`. */
export const kavenegarError = (code: number): RecordedResponse => ({
  status: code,
  body: JSON.stringify({ return: { status: code, message: `خطا ${code} از سوی ارائه‌دهنده` } }),
});

export const PERMANENT_CODES = [400, 404, 405, 406, 411, 413, 414, 422, 428, 431, 432] as const;
export const ACCOUNT_CODES = [401, 403, 407, 416, 418, 424, 426, 427, 429, 501] as const;
export const OTHER_TRANSIENT_CODES = [402, 409, 451] as const;
