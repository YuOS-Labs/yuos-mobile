// The phone's own screen lock, as expo-local-authentication reports and uses it.
// A test describes the phone in `device` and what the person holding it does at
// a prompt in `device.answer`.
export const AuthenticationType = { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 };
export const SecurityLevel = { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 };

export const device = {};
/** Every prompt that reached the screen: the options it was asked with, and `with`: 'biometrics' or 'passcode'. */
export const prompts = [];
/** A phone with Face ID and a passcode, whose owner passes every prompt. */
export function reset() {
  Object.assign(device, {
    hardware: true,       // has a face or fingerprint sensor
    biometrics: true,     // a face or fingerprint is enrolled
    passcode: true,       // a PIN, pattern or password is set
    answer: 'success',    // or an error such as 'user_cancel'; or a function that returns either, also as a promise
    broken: false,        // every call throws
  });
  prompts.length = 0;
}
reset();

const biometric = () => device.hardware && device.biometrics;
function check() { if (device.broken) throw new Error('local authentication is not available'); }

export async function hasHardwareAsync() { check(); return device.hardware; }
export async function isEnrolledAsync() { check(); return biometric(); }
export async function supportedAuthenticationTypesAsync() { check(); return device.hardware ? [AuthenticationType.FACIAL_RECOGNITION] : []; }
export async function getEnrolledLevelAsync() {
  check();
  return biometric() ? SecurityLevel.BIOMETRIC_STRONG : device.passcode ? SecurityLevel.SECRET : SecurityLevel.NONE;
}
/**
 * As on a phone: without an enrolled face or fingerprint the passcode is asked
 * for, unless the caller ruled that out; with neither, nothing can be asked.
 */
export async function authenticateAsync(options = {}) {
  check();
  if (!biometric() && (options.disableDeviceFallback || !device.passcode)) {
    return { success: false, error: device.passcode ? 'not_enrolled' : 'passcode_not_set' };
  }
  prompts.push({ ...options, with: biometric() ? 'biometrics' : 'passcode' });
  const answer = typeof device.answer === 'function' ? await device.answer(options) : device.answer;
  return answer === 'success' ? { success: true } : { success: false, error: answer };
}
export async function cancelAuthenticate() {}
