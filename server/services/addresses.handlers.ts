import { defineEventHandler, getRouterParams, setResponseHeader, setResponseStatus, type H3Event } from "h3";
import { z } from "zod";
import {
  addressInputSchema,
  addressUpdateSchema,
  type AddressInput,
  type AddressListResponse,
  type AddressResponse,
  type AddressUpdateInput,
} from "../../shared/schemas/address";
import { DomainError } from "../utils/domain-errors";
import { parseBody } from "../utils/parse-body";
import { authorizeUser } from "./authorization";
import type { ResolvedSession } from "./session.service";

export interface AddressHandlerDeps {
  resolveSession: (event: H3Event) => Promise<ResolvedSession | null>;
  addresses: {
    list: (userId: string) => Promise<AddressListResponse>;
    create: (userId: string, input: AddressInput) => Promise<AddressResponse>;
    update: (userId: string, id: string, input: AddressUpdateInput) => Promise<AddressResponse>;
    setDefault: (userId: string, id: string) => Promise<AddressResponse>;
    remove: (userId: string, id: string) => Promise<void>;
  };
}

const idSchema = z.string().uuid();

/**
 * The shopper's saved-address endpoints (profile spec "Manage saved addresses"). A caller without a
 * valid session gets 401 before anything is read or written; the owner is always the session's user,
 * never the client; every id is checked against that owner, so another user's id (or one that is not
 * an id at all) answers 404; every answer is `private, no-store`. Origin CSRF for the writes is
 * applied by the `/api/v1` middleware.
 */
export function createAddressHandlers({ resolveSession, addresses }: AddressHandlerDeps) {
  const user = async (event: H3Event) => {
    setResponseHeader(event, "cache-control", "private, no-store");
    return authorizeUser(await resolveSession(event));
  };
  const id = (event: H3Event) => {
    const parsed = idSchema.safeParse(getRouterParams(event).id);
    if (!parsed.success) throw new DomainError(404, "Not Found", "address_not_found");
    return parsed.data;
  };

  return {
    list: defineEventHandler(async (event): Promise<AddressListResponse> => {
      const { userId } = await user(event);
      return addresses.list(userId);
    }),
    create: defineEventHandler(async (event): Promise<AddressResponse> => {
      const { userId } = await user(event);
      const created = await addresses.create(userId, await parseBody(event, addressInputSchema));
      setResponseStatus(event, 201);
      return created;
    }),
    update: defineEventHandler(async (event): Promise<AddressResponse> => {
      const { userId } = await user(event);
      const addressId = id(event);
      return addresses.update(userId, addressId, await parseBody(event, addressUpdateSchema));
    }),
    setDefault: defineEventHandler(async (event): Promise<AddressResponse> => {
      const { userId } = await user(event);
      return addresses.setDefault(userId, id(event));
    }),
    remove: defineEventHandler(async (event) => {
      const { userId } = await user(event);
      await addresses.remove(userId, id(event));
      setResponseStatus(event, 204);
      return null;
    }),
  };
}
