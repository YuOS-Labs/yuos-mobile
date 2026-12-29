// Preconditions for suites that reach a computer the way the app does today. Native clients
// know a computer by the stable `pc:` id made from its key (the cloud's device id is only the
// relay's address for it), and reach a directly paired one over the same encrypted channel.
// Only the browser talks HTTP with a bearer token.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO, repo, restart, b64 } from './harness.mjs';
import { startLan, computer } from './fake-cloud.mjs';
import { publicKey } from './noise-ref.mjs';

/** The id the app gives the computer that holds this private key. */
export async function stableId(privateKey) {
  const { computerId } = await repo('lib/computerBindings.ts');
  return computerId(b64(publicKey(privateKey)));
}

/**
 * The browser build of these modules, as a separate app instance. Metro picks the `.web.ts`
 * files there; this does the same for the two modules that have one, only while loading.
 * Call it after the native modules were imported.
 */
export async function webBuild(...modules) {
  const { local } = globalThis.__yuTest;
  const platform = ['services/webPairing', 'services/tokenStorage'];
  for (const name of platform) local.set(name, pathToFileURL(path.join(REPO, `${name}.web.ts`)).href);
  try {
    const app = restart();
    const loaded = [];
    for (const module of modules) loaded.push(await app(module));
    return loaded;
  } finally {
    for (const name of platform) local.delete(name);
  }
}

/**
 * A computer on the local network that this phone is paired with directly. The app's own
 * opener, verification and encryption are used; only the private network address it dials is
 * routed to this machine. `respond` sees the requests made after the connection was verified.
 */
export async function directComputer(cloud, privateKey, respond) {
  const { openDirect } = await repo('services/relay/direct.ts');
  cloud.registerDirectOpener(openDirect);
  // The two requests with which the app verifies a new direct connection, in this order.
  let verifying = false;
  const lan = await startLan(computer(privateKey, {
    respond: (request) => {
      if (request.path === '/api/phone-binding') {
        verifying = true;
        return { body: JSON.stringify({ via: ['direct'] }) };
      }
      if (verifying && request.path === '/api/meta') {
        verifying = false;
        return { body: JSON.stringify({ hostname: 'lan-pc' }) };
      }
      return respond(request);
    },
  }));
  const [, port] = lan.address.split(':');
  const address = `10.77.0.1:${port}`;
  const Socket = globalThis.WebSocket;
  globalThis.WebSocket = class extends Socket {
    constructor(url, ...args) {
      super(url === `ws://${address}` ? `ws://${lan.address}` : url, ...args);
    }
  };
  const id = await stableId(privateKey);
  return {
    id,
    close: () => lan.close(),
    /** Saves the pairing and connects, as after pairing on the local network. */
    async pair() {
      await cloud.saveDirectComputer({ pc_public_key: b64(publicKey(privateKey)), name: 'LAN PC', addresses: [address], server: null });
      await cloud.connectComputer(id);
    },
  };
}
