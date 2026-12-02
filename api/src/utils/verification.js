export function normalizeVerificationCode(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) > 0x06ff ? digit.charCodeAt(0) - 0x06f0 : digit.charCodeAt(0) - 0x0660))
    .replace(/[^0-9]/g, '');
}
