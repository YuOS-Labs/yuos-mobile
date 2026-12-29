// Stands in for services/api.ts where a test only needs the computer's answers.
// `routes` maps a path prefix to a handler: (pathWithQuery, init) => value.
export const routes = new Map();
export const calls = [];
function answer(path, init) {
  calls.push({ path, init });
  for (const [prefix, handler] of routes) if (path.startsWith(prefix)) return handler(path, init);
  if (path === '/api/meta') return { features: { file_digest: 1 } };
  throw Object.assign(new Error(`no route for ${path}`), { status: 404 });
}
export async function request(path, init = {}) { return answer(path, init); }
export async function requestBytes(path, init = {}) { return answer(path, init); }
/** As in services/api.ts. The stand-in has one computer, and it is never switched. */
export class ComputerChangedError extends Error {}
export const requestsForCurrentComputer = () => ({ request, requestBytes, checkComputer() {}, computer: 'lan:http://computer.test' });
