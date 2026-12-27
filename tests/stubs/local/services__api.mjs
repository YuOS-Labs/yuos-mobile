// Stands in for services/api.ts where a test only needs the computer's answers.
// `routes` maps a path prefix to a handler: (pathWithQuery, init) => value.
export const routes = new Map();
export const calls = [];
function answer(path, init) {
  calls.push({ path, init });
  for (const [prefix, handler] of routes) if (path.startsWith(prefix)) return handler(path, init);
  throw Object.assign(new Error(`no route for ${path}`), { status: 404 });
}
export async function request(path, init = {}) { return answer(path, init); }
export async function requestBytes(path, init = {}) { return answer(path, init); }
