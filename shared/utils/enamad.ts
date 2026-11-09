// Enamad, Iran's e-commerce trust seal. The footer shows its badge (an image served by Enamad, linked to the
// verification page) and the CSP allows that one image origin, only when a seal id and code are configured.
// Enamad checks the requesting domain, so the badge only renders on the registered production domain.
export const ENAMAD_TRUST_SEAL_ORIGIN = "https://trustseal.enamad.ir";

export interface EnamadSeal {
  id: string;
  code: string;
}

/** The configured seal, or null when either part is blank. */
export function enamadSeal(id: string | undefined, code: string | undefined): EnamadSeal | null {
  return id && code ? { id, code } : null;
}

const query = (seal: EnamadSeal) => `id=${encodeURIComponent(seal.id)}&Code=${encodeURIComponent(seal.code)}`;

/** Enamad's verification page for the seal (the badge's link target). */
export const enamadSealPageUrl = (seal: EnamadSeal) => `${ENAMAD_TRUST_SEAL_ORIGIN}/?${query(seal)}`;
/** The badge image Enamad serves for the seal. */
export const enamadSealImageUrl = (seal: EnamadSeal) => `${ENAMAD_TRUST_SEAL_ORIGIN}/logo.aspx?${query(seal)}`;
