export function isStableComputerId(id: string): boolean {
  return /^pc:[0-9a-f]{32}$/.test(id);
}

/** Downloads and approvals share the same owner across connection methods. */
export function computerOwner(id: string, kind: 'cloud' | 'lan' = 'cloud'): string {
  return isStableComputerId(id) ? id : `${kind}:${id}`;
}

export function chatKeySuffix(id: string): string {
  // SecureStore forbids colons. Legacy cloud suffixes always start with a dot,
  // so an underscore keeps even a cloud id like "pc.<hex>" separate.
  return isStableComputerId(id) ? `_pc.${id.slice(3)}` : `.${id}`;
}
