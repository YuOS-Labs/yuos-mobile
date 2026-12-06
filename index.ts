type ErrorHandler = (error: Error, isFatal?: boolean) => void;
const errorUtils = (global as unknown as {
  ErrorUtils?: { getGlobalHandler(): ErrorHandler; setGlobalHandler(handler: ErrorHandler): void };
}).ErrorUtils;
const previousGlobalHandler = errorUtils?.getGlobalHandler();

errorUtils?.setGlobalHandler((error, isFatal) => {
  console.error('[JS CRASH]', isFatal ? 'fatal' : 'error', error?.message, error?.stack);
  previousGlobalHandler?.(error, isFatal);
});

import 'expo-router/entry';
