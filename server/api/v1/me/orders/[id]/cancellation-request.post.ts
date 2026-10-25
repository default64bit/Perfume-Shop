import { getRouterParam, setResponseStatus } from "h3";
import { z } from "zod";
import { cancellationRequestBodySchema } from "../../../../../../shared/schemas/cancellation-requests";
import { requestOrderCancellation } from "../../../../../services/cancellation-request.service";
import { DomainError } from "../../../../../utils/domain-errors";
import { parseBody } from "../../../../../utils/parse-body";
import { requireUser } from "../../../../../utils/require-auth";

// The owner asks to cancel a paid or processing order. Another shopper's order is `404`; a state that cannot be
// cancelled, a request already open and the third-request limit are `409`. There is no withdraw endpoint.
export default defineEventHandler(async (event) => {
  const { userId } = await requireUser(event);
  const id = z.string().uuid().safeParse(getRouterParam(event, "id"));
  if (!id.success) throw new DomainError(404, "Not Found", "order_not_found");
  const body = await parseBody(event, cancellationRequestBodySchema);
  const result = await requestOrderCancellation({ db: useDb(), userId }, id.data, body);
  setResponseStatus(event, 201);
  return result;
});
