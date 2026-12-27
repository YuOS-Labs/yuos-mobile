// The few pieces of React Native the tested modules touch. A test picks the platform with
// `globalThis.__yuTest.os = 'android'` before it imports the module under test.
const os = () => globalThis.__yuTest.os ?? 'ios';
export const Platform = {
  get OS() { return os(); },
  select: (choices) => (os() in choices ? choices[os()] : choices.default),
};
/** What the app handed to the share sheet. */
export const shared = [];
export const Share = {
  share: async (content, options) => { shared.push({ content, options }); return { action: 'sharedAction' }; },
};
/** The alerts the app showed. */
export const alerts = [];
export const Alert = {
  alert: (title, message, buttons) => { alerts.push({ title, message, buttons }); },
};
