import { getRouterParam } from "h3";
import { z } from "zod";
import { refundDestinationBodySchema } from "../../../../../../shared/schemas/refund-destination";
import { setReturnDestination } from "../../../../../services/refund-destination.service";
import { DomainError } from "../../../../../utils/domain-errors";
import { parseBody } from "../../../../../utils/parse-body";
import { useRefundDestinationKeys } from "../../../../../utils/refund-keys";
import { requireUser } from "../../../../../utils/require-auth";

// The shopper adds or changes the card or IBAN the shop returns their money to, once a reconciliation admin asked for
// it. Nothing asked: `409 refund_destination_not_needed`; another shopper's order is `404`. The answer never carries the value.
export default defineEventHandler(async (event) => {
  const { userId } = await requireUser(event);
  const id = z.string().uuid().safeParse(getRouterParam(event, "id"));
  if (!id.success) throw new DomainError(404, "Not Found", "order_not_found");
  const body = await parseBody(event, refundDestinationBodySchema);
  return setReturnDestination({ db: useDb(), userId, keys: useRefundDestinationKeys() }, id.data, body);
});
