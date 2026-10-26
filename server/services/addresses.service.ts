import { ADDRESS_LIMIT, type AddressInput, type AddressListResponse, type AddressResponse, type AddressUpdateInput } from "../../shared/schemas/address";
import type { Db } from "../database/types";
import * as repository from "../repositories/addresses.repository";
import { DomainError } from "../utils/domain-errors";

interface Base {
  db: Db;
  userId: string;
}

const notFound = () => new DomainError(404, "Not Found", "address_not_found");
const limitReached = () => new DomainError(409, "Conflict", "address_limit_reached");

const toResponse = (row: repository.AddressRow): AddressResponse => ({ ...row, createdAt: row.createdAt.toISOString() });

/** The user's saved addresses, the default first and then newest first. */
export async function listAddresses({ db, userId }: Base): Promise<AddressListResponse> {
  return { items: (await repository.listForUser(db, userId)).map(toResponse) };
}

/**
 * Saves an address. In one transaction under the user's address lock, so concurrent creates cannot
 * pass the cap together: at most 10 per user, and the first one becomes the default.
 */
export async function createAddress({ db, userId, input }: Base & { input: AddressInput }): Promise<AddressResponse> {
  return db.transaction(async (tx) => {
    await repository.lockUserAddresses(tx, userId);
    const existing = await repository.countForUser(tx, userId);
    if (existing >= ADDRESS_LIMIT) throw limitReached();
    return toResponse(await repository.insert(tx, userId, { ...input, isDefault: existing === 0 }));
  });
}

/** Edits the given fields of an address the user owns; another user's id is a 404. Past orders keep their own snapshot. */
export async function updateAddress({ db, userId, id, input }: Base & { id: string; input: AddressUpdateInput }): Promise<AddressResponse> {
  const row = await repository.update(db, userId, id, input);
  if (!row) throw notFound();
  return toResponse(row);
}

/** Makes the address the user's only default: the old one is cleared first, in the same transaction. Idempotent. */
export async function setDefaultAddress({ db, userId, id }: Base & { id: string }): Promise<AddressResponse> {
  return db.transaction(async (tx) => {
    await repository.lockUserAddresses(tx, userId);
    const current = await repository.findOwned(tx, userId, id);
    if (!current) throw notFound();
    if (current.isDefault) return toResponse(current);
    await repository.clearDefault(tx, userId);
    const row = await repository.setDefault(tx, userId, id);
    if (!row) throw notFound();
    return toResponse(row);
  });
}

/** Deletes an address the user owns. Deleting the default leaves the user with no default; nothing is promoted. */
export async function deleteAddress({ db, userId, id }: Base & { id: string }): Promise<void> {
  await db.transaction(async (tx) => {
    await repository.lockUserAddresses(tx, userId);
    if (!(await repository.remove(tx, userId, id))) throw notFound();
  });
}
