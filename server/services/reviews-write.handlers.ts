import { createError, defineEventHandler, getRouterParams, readBody, setResponseHeader, setResponseStatus, type H3Event } from "h3";
import { perfumeIdParamSchema } from "../../shared/schemas/favorites";
import { submitReviewSchema, type MyReviewState, type SubmitReviewInput } from "../../shared/schemas/review-write";
import { authorizeUser } from "./authorization";
import type { ResolvedSession } from "./session.service";

export interface ReviewWriteHandlerDeps {
  resolveSession: (event: H3Event) => Promise<ResolvedSession | null>;
  reviews: {
    state: (userId: string, perfumeId: string) => Promise<MyReviewState>;
    submit: (userId: string, perfumeId: string, input: SubmitReviewInput) => Promise<MyReviewState>;
  };
}

const validation = (fieldErrors?: Record<string, string[]>) =>
  createError({ statusCode: 400, statusMessage: "Bad Request", data: { code: "validation_failed", ...(fieldErrors ? { fieldErrors } : {}) } });

/**
 * The shopper's private review endpoints: a signed-in user is required (401 before any data is
 * touched), every response is `private, no-store`, input is validated with Zod, and only the caller's
 * own rows are read or written. Origin CSRF for the POST is applied by the `/api/v1` middleware.
 */
export function createReviewWriteHandlers({ resolveSession, reviews }: ReviewWriteHandlerDeps) {
  const user = async (event: H3Event) => {
    setResponseHeader(event, "cache-control", "private, no-store");
    return authorizeUser(await resolveSession(event));
  };
  const perfumeId = (event: H3Event) => {
    const params = perfumeIdParamSchema.safeParse(getRouterParams(event));
    if (!params.success) throw validation();
    return params.data.perfumeId;
  };

  return {
    state: defineEventHandler(async (event): Promise<MyReviewState> => {
      const { userId } = await user(event);
      return reviews.state(userId, perfumeId(event));
    }),
    submit: defineEventHandler(async (event): Promise<MyReviewState> => {
      const { userId } = await user(event);
      const id = perfumeId(event);
      const body = submitReviewSchema.safeParse(await readBody(event).catch(() => undefined));
      if (!body.success) throw validation(body.error.flatten().fieldErrors as Record<string, string[]>);
      const result = await reviews.submit(userId, id, body.data);
      setResponseStatus(event, 201);
      return result;
    }),
  };
}
