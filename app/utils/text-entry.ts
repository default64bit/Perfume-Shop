// Input types that raise the on-screen keyboard. Checkboxes, radios, ranges, buttons and pickers do not.
const TEXT_INPUT_TYPES = new Set(["text", "search", "email", "tel", "url", "password", "number"]);

/** Whether focusing this element raises a phone's on-screen keyboard. */
export function isTextEntry(element: Element | null | undefined): boolean {
  if (!element) return false;
  if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
  if (element instanceof HTMLInputElement) return !element.readOnly && !element.disabled && TEXT_INPUT_TYPES.has(element.type);
  return element instanceof HTMLElement && element.isContentEditable;
}
