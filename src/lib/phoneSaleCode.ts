let pending: string[] = [];

export function pushPhoneSaleCode(code: string) {
  const trimmed = code.trim();
  if (!trimmed) return;
  pending.push(trimmed);
  window.dispatchEvent(new CustomEvent("brickstock-sale-code"));
}

export function takePhoneSaleCodes(): string[] {
  const codes = pending;
  pending = [];
  return codes;
}
