import { createAddressHandlers } from "../services/addresses.handlers";
import { createAddress, deleteAddress, listAddresses, setDefaultAddress, updateAddress } from "../services/addresses.service";
import { resolveAuthSession } from "./auth-session";
import { useDb } from "./db";

/** The production wiring of the address handlers: real session resolution and database. */
export const addressHandlers = createAddressHandlers({
  resolveSession: resolveAuthSession,
  addresses: {
    list: (userId) => listAddresses({ db: useDb(), userId }),
    create: (userId, input) => createAddress({ db: useDb(), userId, input }),
    update: (userId, id, input) => updateAddress({ db: useDb(), userId, id, input }),
    setDefault: (userId, id) => setDefaultAddress({ db: useDb(), userId, id }),
    remove: (userId, id) => deleteAddress({ db: useDb(), userId, id }),
  },
});
