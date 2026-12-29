export type CodeProblem = 'old_token' | 'invalid_code_format';

/** Normalizes the 12-character one-time code. `serve.token` from older versions is recognized, never used. */
export function normalizePairingCode(input: string): { code: string } | { problem: CodeProblem } {
  const text = input.replace(/[\s-]/g, '');
  if (/^[A-Za-z0-9_]{64}$/.test(text)) return { problem: 'old_token' };
  // Uppercasing maps some other letters into A-Z, so check the alphabet first.
  if (!/^[A-Za-z0-7]{12}$/.test(text)) return { problem: 'invalid_code_format' };
  return { code: text.toUpperCase().replace(/0/g, 'O').replace(/1/g, 'I') };
}

/** `version_mismatch` and the like are the server's own codes; the others come from this phone. */
export type ManualPairingCode =
  // Input, before any request.
  | 'http_address' | 'invalid_address' | 'old_token' | 'invalid_code_format'
  // Checking the address, before the code is sent.
  | 'unreachable' | 'certificate' | 'redirected' | 'unsupported_server'
  // Redeeming the code.
  | 'busy' | 'invalid_request' | 'version_mismatch' | 'phone_limit'
  | 'invalid_code' | 'code_used' | 'code_expired' | 'unknown_result'
  // After the code was redeemed.
  | 'connection_failed' | 'websocket_unavailable' | 'authorization_expired' | 'not_saved'
  | 'app_update_required' | 'cancelled' | 'in_progress';

/** `retry`: call connect() again with the same input. `edit`: correct the input. `new_code`: generate a code. */
export type ManualPairingAction = 'retry' | 'edit' | 'new_code' | 'update' | 'none';

const CHECK_CERTIFICATE = 'Check that its certificate is valid, trusted by this phone and issued for this address.';

const failures: Record<ManualPairingCode, [ManualPairingAction, string]> = {
  http_address: ['edit', 'Use an https:// address. To connect to a computer on your network without a certificate, scan its code.'],
  invalid_address: ['edit', 'Check the server address.'],
  old_token: ['new_code', 'Generate a new 12-character pairing code on your computer.'],
  invalid_code_format: ['edit', 'Check the pairing code. It has 12 letters and digits.'],
  unreachable: ['retry', `Could not reach the server. Check the address, port and your network. ${CHECK_CERTIFICATE}`],
  certificate: ['retry', `Could not verify the server. ${CHECK_CERTIFICATE}`],
  redirected: ['edit', 'This address redirects to another server. Enter the final address.'],
  unsupported_server: ['update', 'This server does not support the new way of pairing. Update Yu OS and check the address.'],
  busy: ['retry', 'The server is busy. Try again later.'],
  invalid_request: ['update', 'The server did not accept the request. Check the pairing code and update the app.'],
  version_mismatch: ['update', 'Update the app or your computer.'],
  phone_limit: ['retry', 'Remove a phone on your computer first, then try again.'],
  invalid_code: ['new_code', 'The pairing code is incorrect or no longer valid. Check it or generate a new one. If it is correct, check that the command and the server on your computer use the same data directory.'],
  code_used: ['new_code', 'This pairing code has already been used. Generate a new one.'],
  code_expired: ['new_code', 'This pairing code has expired. Generate a new one.'],
  unknown_result: ['retry', 'Your computer may or may not have received the pairing code. Check your network, then try again.'],
  connection_failed: ['retry', 'The pairing code was accepted, but the secure connection failed. Try again.'],
  websocket_unavailable: ['retry', 'The server was found, but its proxy does not forward WebSocket connections. Fix the proxy, then try again.'],
  authorization_expired: ['new_code', 'The pairing was not completed in time. Generate a new pairing code.'],
  not_saved: ['retry', 'Your computer authorized this phone, but pairing was not completed. Try again.'],
  app_update_required: ['update', 'Update the app to connect this way.'],
  cancelled: ['none', 'Pairing was cancelled.'],
  in_progress: ['none', 'Pairing is already in progress.'],
};

const beforeSending = new Set<ManualPairingCode>(['unreachable', 'certificate', 'redirected', 'unsupported_server']);

/** `message` can be shown as it is. It never contains text from the server. */
export class ManualPairingError extends Error {
  readonly action: ManualPairingAction;

  constructor(
    public readonly code: ManualPairingCode,
    /** A request with this pairing code was sent and may have used it. */
    public readonly codeMayBeUsed = false,
  ) {
    const [action, text] = failures[code];
    let message = text;
    if (beforeSending.has(code) && !codeMayBeUsed) message += ' The pairing code has not been used.';
    if (code === 'cancelled' && codeMayBeUsed) {
      message += ' The pairing code may have been used. Generate a new one to connect again.';
    }
    super(message);
    this.name = 'ManualPairingError';
    this.action = action;
  }
}
