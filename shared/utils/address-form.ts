import { addressInputSchema, type AddressInput, type AddressResponse } from "../schemas/address";
import { formatPhoneForDisplay, toLocaleDigits, type DigitLocale } from "./locale-digits";

export type AddressField = "label" | "province" | "city" | "postalCode" | "addressText" | "recipientPhone";
export type AddressFormValues = Record<AddressField, string>;
export type AddressErrorKey = "required" | "too_long" | "control_characters" | "invalid" | "invalid_postal_code" | "invalid_phone";
export type AddressErrors = Partial<Record<AddressField, AddressErrorKey>>;

const FIELDS: readonly AddressField[] = ["label", "province", "city", "postalCode", "addressText", "recipientPhone"];
const ERROR_KEYS: readonly string[] = ["required", "too_long", "control_characters", "invalid", "invalid_postal_code", "invalid_phone"];
const isErrorKey = (value: string | undefined): value is AddressErrorKey => value !== undefined && ERROR_KEYS.includes(value);

export const emptyAddressForm = (): AddressFormValues => ({ label: "", province: "", city: "", postalCode: "", addressText: "", recipientPhone: "" });

/** An edit starts from the saved values: digits in the locale's script, the phone in its local `0912 000 0000` form. */
export function formFromAddress(address: AddressResponse, digits: DigitLocale): AddressFormValues {
  return {
    label: address.label ?? "",
    province: address.province,
    city: address.city,
    postalCode: toLocaleDigits(address.postalCode, digits),
    addressText: address.addressText,
    recipientPhone: formatPhoneForDisplay(address.recipientPhone, digits),
  };
}

export type AddressValidation = { ok: true; input: AddressInput } | { ok: false; errors: AddressErrors };

/** The shared address schema applied to the form: the cleaned input when valid, else the error key per field. */
export function validateAddressForm(values: AddressFormValues): AddressValidation {
  const parsed = addressInputSchema.safeParse(values);
  if (parsed.success) return { ok: true, input: parsed.data };
  const errors: AddressErrors = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0] as AddressField | undefined;
    if (field && FIELDS.includes(field) && !errors[field] && isErrorKey(issue.message)) errors[field] = issue.message;
  }
  return { ok: false, errors };
}

/** Maps the API's `fieldErrors` onto the form's fields; keys the form does not know are dropped. */
export function addressErrorsFromServer(fieldErrors: Record<string, string[]> | undefined): AddressErrors {
  const errors: AddressErrors = {};
  for (const field of FIELDS) {
    const key = fieldErrors?.[field]?.[0];
    if (isErrorKey(key)) errors[field] = key;
  }
  return errors;
}
