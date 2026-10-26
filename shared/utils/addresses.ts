import type { AddressResponse } from "../schemas/address";

/** The list's order: the default first, then the newest, with the id breaking ties (as the API orders it). */
export function sortAddresses(items: readonly AddressResponse[]): AddressResponse[] {
  return [...items].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

/** The list after one address became the only default. An id that is not in the list changes nothing. */
export function applyDefault(items: readonly AddressResponse[], id: string): AddressResponse[] {
  if (!items.some((item) => item.id === id)) return sortAddresses(items);
  return sortAddresses(items.map((item) => ({ ...item, isDefault: item.id === id })));
}

/** The list after a create; a created default clears the previous one so there is only ever one. */
export function applyCreated(items: readonly AddressResponse[], created: AddressResponse): AddressResponse[] {
  const rest = created.isDefault ? items.map((item) => ({ ...item, isDefault: false })) : items;
  return sortAddresses([...rest, created]);
}

export function applyUpdated(items: readonly AddressResponse[], updated: AddressResponse): AddressResponse[] {
  return sortAddresses(items.map((item) => (item.id === updated.id ? updated : item)));
}

/** The list after a delete: nothing is promoted to default. */
export function applyRemoved(items: readonly AddressResponse[], id: string): AddressResponse[] {
  return items.filter((item) => item.id !== id);
}
