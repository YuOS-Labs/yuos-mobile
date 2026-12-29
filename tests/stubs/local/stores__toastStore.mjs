/** Messages the app showed to the user. */
export const toasts = [];
export const useToastStore = { getState: () => ({ show: (message, type) => toasts.push({ message, type }) }) };
