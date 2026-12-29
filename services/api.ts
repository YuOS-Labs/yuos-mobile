/**
 * Client for the Yu agent web API of the selected computer: directly on the
 * local network (`yu agent serve`) or through the encrypted Yu cloud relay.
 */
import { computerOwner } from '../lib/computerScope';
import { savePairing, type Pairing } from './tokenStorage';
import { relayRequest, relayRequestBytes } from './cloud';
import { RelayError } from './relay/transport';

const TOKEN_TTL_SECONDS = 60 * 60;
const TOKEN_REFRESH_MARGIN_MS = 60_000;

let pairing: Pairing | null = null;
let selection = 0;

export function setPairing(next: Pairing | null) {
  if (!cloudComputerId && pairing?.baseUrl !== next?.baseUrl) selection++;
  pairing = next;
}

export function getPairingState(): Pairing | null {
  return pairing;
}

let cloudComputerId: string | null = null;

/** Routes requests through the relay to this cloud computer instead of the LAN pairing. */
export function setCloudComputer(id: string | null) {
  if (cloudComputerId !== id) selection++;
  cloudComputerId = id;
}

export function getCloudComputer(): string | null {
  return cloudComputerId;
}

export function relayErrorMessage(err: RelayError): string {
  if (err.code === 'device_offline') return 'Your computer is offline.';
  if (err.code === 'phone_authorization_required') return 'This phone is not authorized on this computer yet.';
  if (err.code === 'computer_key_changed') return "This computer's key has changed. Scan its code again to keep using it.";
  if (err.code === 'cloud_server_not_configured') {
    return 'Cloud access is not configured in this build. Set YUOS_CLOUD_SERVER and rebuild.';
  }
  return 'Could not reach your computer.';
}

export function parsePairingAddress(address: string) {
  const value = address.trim();
  const invalid = new Error('Enter the full computer address, including http:// or https://.');
  if (!/^https?:\/\/[^/\\\s]/i.test(value)) throw invalid;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid;
  }
  if (url.username || url.password || /[?#]/.test(value)) throw invalid;
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase());
  return {
    baseUrl: url.href.replace(/\/+$/, ''),
    requiresConfirmation: url.protocol === 'http:' && !loopback,
  };
}

async function errorFromResponse(resp: Response): Promise<Error> {
  return errorFromText(resp.status, await resp.text().catch(() => ''));
}

function errorFromText(status: number, text: string): Error & { status: number } {
  let errorCode: string | undefined;
  let message = text || `Request failed (${status})`;
  try {
    const body = JSON.parse(text);
    if (typeof body?.code === 'string') errorCode = body.code;
    if (body?.error) message = String(body.error);
  } catch { /* not JSON */ }
  return Object.assign(new Error(message), { status, errorCode });
}

/** Exchange the computer's pairing code for a short-lived access token. */
export async function exchangeToken(baseUrl: string, code: string): Promise<Pairing> {
  const resp = await fetch(`${baseUrl}/api/auth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bootstrap ${code}` },
    body: JSON.stringify({ ttl_seconds: TOKEN_TTL_SECONDS }),
  });
  if (resp.status === 401 || resp.status === 403) throw new Error('Invalid pairing code');
  if (!resp.ok) throw await errorFromResponse(resp);
  const data = await resp.json();
  return { baseUrl, code, token: data.access_token, expiresAt: data.expires_at * 1000 };
}

let refreshPromise: Promise<Pairing> | null = null;

async function refreshToken(): Promise<Pairing> {
  if (!pairing) throw new Error('Not connected to a computer');
  if (!refreshPromise) {
    const { baseUrl, code } = pairing;
    refreshPromise = exchangeToken(baseUrl, code)
      .then(async (next) => {
        pairing = next;
        await savePairing(next);
        return next;
      })
      .finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
}

/** Base URL and a valid bearer token, refreshing the token when it is about to expire. */
export async function getAccess(forceRefresh = false): Promise<{ baseUrl: string; token: string }> {
  if (!pairing) throw new Error('Not connected to a computer');
  let current = pairing;
  if (forceRefresh || !current.token || !current.expiresAt || current.expiresAt - TOKEN_REFRESH_MARGIN_MS < Date.now()) {
    current = await refreshToken();
  }
  return { baseUrl: current.baseUrl, token: current.token! };
}

function rethrowRelayError(err: unknown): never {
  if (!(err instanceof RelayError)) throw err;
  const error = new Error(relayErrorMessage(err));
  if (err.code === 'computer_key_changed' || err.code === 'phone_authorization_required') {
    throw Object.assign(error, { status: 403 });
  }
  // Several relay failures share a display message. Keep the code for transfer retries.
  throw Object.assign(error, { relayCode: err.code });
}

async function cloudRequest<T>(deviceId: string, path: string, init: RequestInit): Promise<T> {
  let text = '';
  const { status } = await relayRequest(
    deviceId,
    {
      method: init.method ?? 'GET',
      path,
      headers: { 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) },
      body: init.body as string | undefined,
    },
    (chunk) => { text += chunk; },
    init.signal ?? undefined,
  ).catch(rethrowRelayError);
  if (status < 200 || status >= 300) throw errorFromText(status, text);
  return (text ? JSON.parse(text) : undefined) as T;
}

export class ComputerChangedError extends Error {}

type BytesInit = { method?: string; body?: Uint8Array<ArrayBuffer> };
type CheckComputer = (accessUrl?: string) => void;

/** Keep a transfer on one computer while allowing its LAN token to change. */
export function requestsForCurrentComputer() {
  const selectedAt = selection;
  const id = cloudComputerId;
  const baseUrl = pairing?.baseUrl;
  if (!id && !pairing) throw new Error('Not connected to a computer');

  function checkComputer(accessUrl?: string) {
    if (!cloudComputerId && !pairing) {
      throw new ComputerChangedError('The transfer stopped because the computer was disconnected.');
    }
    const sameComputer = id ? cloudComputerId === id : !cloudComputerId && pairing?.baseUrl === baseUrl;
    // A shared token refresh may have started with a different pairing.
    if (!sameComputer || (accessUrl !== undefined && accessUrl !== baseUrl)) {
      throw new ComputerChangedError('The transfer stopped because you switched to another computer.');
    }
  }

  // Even the last response can arrive after the user has switched computers.
  function checkedResult<T>(result: T): T {
    checkComputer();
    return result;
  }

  return {
    // Downloads and approvals also stop if the user left and returned between two checks.
    checkComputer(accessUrl?: string) {
      checkComputer(accessUrl);
      if (selection !== selectedAt) {
        throw new ComputerChangedError('The transfer stopped because you switched to another computer.');
      }
    },
    computer: id ? computerOwner(id) : `lan:${baseUrl}`,
    request: <T>(path: string, init?: RequestInit) => request<T>(path, init, checkComputer).then(checkedResult),
    requestBytes: (path: string, init?: BytesInit) => requestBytes(path, init, checkComputer).then(checkedResult),
  };
}

export async function request<T>(
  path: string, init: RequestInit = {}, checkComputer?: CheckComputer, retryUnauthorized = true,
): Promise<T> {
  checkComputer?.();
  if (cloudComputerId) return cloudRequest<T>(cloudComputerId, path, init);
  const send = async (forceRefresh: boolean) => {
    if (forceRefresh) checkComputer?.();
    const { baseUrl, token } = await getAccess(forceRefresh);
    checkComputer?.(baseUrl);
    return fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers as Record<string, string>),
        Authorization: `Bearer ${token}`,
      },
    });
  };
  let resp = await send(false);
  if (resp.status === 401 && retryUnauthorized) resp = await send(true);
  if (!resp.ok) throw await errorFromResponse(resp);
  const text = await resp.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** One request with a binary body or response, for file transfers. */
export async function requestBytes(
  path: string,
  init: BytesInit = {},
  checkComputer?: CheckComputer,
): Promise<Uint8Array> {
  checkComputer?.();
  const method = init.method ?? 'GET';
  const headers = { 'Content-Type': 'application/octet-stream' };
  if (cloudComputerId) {
    const { status, body } = await relayRequestBytes(cloudComputerId, { method, path, headers, body: init.body })
      .catch(rethrowRelayError);
    if (status < 200 || status >= 300) throw errorFromText(status, new TextDecoder().decode(body));
    return body;
  }
  const send = async (forceRefresh: boolean) => {
    if (forceRefresh) checkComputer?.();
    const { baseUrl, token } = await getAccess(forceRefresh);
    checkComputer?.(baseUrl);
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: { ...headers, Authorization: `Bearer ${token}` },
      body: init.body,
    });
  };
  let resp = await send(false);
  if (resp.status === 401) resp = await send(true);
  if (!resp.ok) throw await errorFromResponse(resp);
  return new Uint8Array(await resp.arrayBuffer());
}

function post<T>(path: string, body: unknown = {}): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

// ── Computer ──────────────────────────────────────────────────────────────

export interface ComputerMeta {
  features?: { enrollment_code?: number; file_digest?: number; approval_statement?: number };
  hostname: string;
  model: string;
  provider: string;
  version: string;
  started_at: number;
  ui?: { title?: string; subtitle?: string };
}

export function getMeta(send = request) {
  return send<ComputerMeta>('/api/meta');
}

// ── Sessions ─────────────────────────────────────────────────────────────

export interface SessionSummary {
  id: string;
  title?: string | null;
  created_at?: string | number;
  updated_at?: string | number;
  archived?: boolean;
  deleted?: boolean;
  preview?: string | null;
  workspace_id?: string | null;
  /** False for conversations the computer can't rename or archive. */
  manageable?: boolean;
  /** The coding agent of the chat, when it isn't Yu. */
  agent_name?: string;
}

export interface HistoryMessage {
  id: number | string;
  role: 'user' | 'assistant';
  text: string;
  ts_ms: number;
  task_id?: string | null;
  tool_calls?: Array<{ id?: string; name?: string }>;
}

export function listSessions() {
  return request<{ n: number; sessions: SessionSummary[] }>('/api/sessions');
}

export function getSessionHistory(sessionId: string) {
  return request<{ messages: HistoryMessage[] }>(
    `/api/sessions/${encodeURIComponent(sessionId)}/history`,
  );
}

export async function createSession(workspaceId: string): Promise<string> {
  const { session } = await post<{ session: SessionSummary }>('/api/sessions', { workspace_id: workspaceId });
  return session.id;
}

export function archiveSession(sessionId: string) {
  return post<unknown>(`/api/sessions/${encodeURIComponent(sessionId)}`, { archived: true });
}

// ── Coding agents ────────────────────────────────────────────────────────

export interface ExternalAgent {
  id: string;
  name: string;
  available: boolean;
}

export interface AgentSession {
  id: string;
  agent_name: string;
  title: string;
  created_ms: number;
  updated_ms: number;
  archived: boolean;
}

export interface AgentOperation {
  tool_call_id: string;
  title: string;
  kind: string;
  fields: Array<{ name: string; value: string }>;
}

/** What an agent asks before it goes on. Keep the original text alongside its display fields. */
export interface AgentPermission {
  /** One stream event, including while its version check finishes. */
  readonly instance: symbol;
  session: string;
  id: string;
  label: string;
  target: string;
  choices: SignedChoice[];
  options: Array<{ id: string; name: string; kind: string }>;
  review: 'phone' | 'computer' | 'none';
  review_reason: string[];
  operation_json: string | null;
  operation_sha256: string;
  operation: AgentOperation | null;
  unavailable?: string;
}

const AGENT_CHAT = 'agent:';

/** The ID an agent's session has among this phone's chats. */
export const agentChatId = (session: string) => AGENT_CHAT + session;

/** The agent session behind a chat ID, or null for a chat with Yu. */
export const agentSessionId = (chat: string) =>
  chat.startsWith(AGENT_CHAT) ? chat.slice(AGENT_CHAT.length) : null;

export function listAgents() {
  return request<ExternalAgent[]>('/api/external-agents');
}

export function listAgentSessions() {
  return request<AgentSession[]>('/api/external-agents/sessions');
}

export function createAgentSession(agent: string, title: string) {
  return post<AgentSession>('/api/external-agents/sessions', { agent, title });
}

export function promptAgent(
  session: string,
  text: string,
  attachments: Array<{ name: string; media_type: string; data: string }>,
) {
  return post(`/api/external-agents/sessions/${encodeURIComponent(session)}/prompt`, { text, attachments });
}

export function cancelAgent(session: string) {
  return post(`/api/external-agents/sessions/${encodeURIComponent(session)}/cancel`);
}

export function declineAgent({ session, id }: AgentPermission, check: CheckComputer) {
  return approvalPost(`/api/external-agents/sessions/${encodeURIComponent(session)}/decline`, { request_id: id }, check);
}

export function challengeAgent({ session, id, operation_sha256 }: AgentPermission, phone: string, check: CheckComputer) {
  return approvalPost<ApprovalChallenge>('/api/phone-approvals/challenge-agent', {
    session, request: id, phone, operation_sha256, statement_version: 2,
  }, check);
}

// ── Workspaces ───────────────────────────────────────────────────────────

export interface Workspace {
  id: string;
  revision: string;
  name: string;
  description: string;
  /** The owner's instructions for chats in this workspace. */
  context: string;
  state: 'active' | 'archived' | 'deleted';
}

export interface WorkspaceView {
  workspace: Workspace;
  notes: { id: string; title: string; content: string; updated_at: string }[];
  tags: { id: string; path: string; kind: 'file' | 'directory' }[];
  objects: { id: string; object: { app_id: string; object_id: string } }[];
}

export type WorkspaceChange =
  | { action: 'update'; draft: Pick<Workspace, 'name' | 'description' | 'context'> }
  | { action: 'archive'; archived: boolean }
  | { action: 'tag'; path: string }
  | { action: 'untag'; tag_id: string }
  | { action: 'detach_object'; member_id: string }
  | { action: 'put_note'; note: { title: string; content: string } }
  | { action: 'forget_note'; note_id: string };

export function listWorkspaces() {
  return request<{ workspaces: Workspace[] }>('/api/workspaces');
}

export function getWorkspace(id: string) {
  return request<WorkspaceView>(`/api/workspaces/${encodeURIComponent(id)}`);
}

export function createWorkspace(name: string) {
  return post<WorkspaceView>('/api/workspaces/control', {
    request: { action: 'create', draft: { name, description: '', context: '' } },
  });
}

export function changeWorkspace({ id, revision }: Workspace, change: WorkspaceChange) {
  return post<WorkspaceView>('/api/workspaces/control', {
    request: { ...change, id, expected_revision: revision },
  });
}

export interface MemoryNote {
  revision: string;
  content: string;
}

export function readMemoryNote(name: string) {
  return post<MemoryNote>('/api/memory/read', { reference: { kind: 'note', name } });
}

export function updateMemoryNote(name: string, { revision, content }: MemoryNote) {
  return post<MemoryNote>('/api/memory/update', { name, revision, content });
}

// ── Agent tasks ──────────────────────────────────────────────────────────

export interface AgentTask {
  id: string;
  session_id: string;
  status: string;
  title: string;
  created_at: string;
  started_at?: string | null;
  finished_at?: string | null;
  error?: string | null;
}

export function listTasks() {
  return request<{ n: number; tasks: AgentTask[] }>('/api/tasks');
}

export function stopTask(id: string) {
  return post(`/api/tasks/${encodeURIComponent(id)}/stop`);
}

// ── Approvals ────────────────────────────────────────────────────────────

export interface ApprovalReview {
  id: string;
  /** A u64 as text. */
  revision: string;
  task_id: string | null;
  verb: string;
  label: string;
  description: string;
  target: string;
  reason: string;
  risk: 'low' | 'medium' | 'high' | 'critical';
  choices: string[];
  details: Array<{ label: string; value: string }>;
  requires_administrator: boolean;
  unavailable?: string;
}

export type SignedChoice = 'allow_once' | 'allow_session';
export type ApprovalChallenge = { challenge: string; statement: string };

// Only the version announced at selection applies to every request. A follow-up belongs to its card.
let approvalSelection: number | undefined;
export function setApprovalVersion(version?: number) {
  approvalSelection = version === 2 ? selection : undefined;
}

/** null means the version could not be read, e.g. while the computer is offline. */
export async function supportsApprovalStatements(): Promise<boolean | null> {
  if (approvalSelection === selection) return true;
  try {
    const route = requestsForCurrentComputer();
    // This is already the card's one follow-up read, even if the LAN token is refused.
    const meta = await getMeta((path, init) => request(path, init, route.checkComputer, false));
    route.checkComputer();
    return meta ? meta.features?.approval_statement === 2 : null;
  } catch {
    return null;
  }
}

/** A new decision always starts with a new tap, including after a 401. */
function approvalPost<T>(path: string, body: unknown, check: CheckComputer) {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) }, check, false);
}

export function listApprovals(send = request) {
  return send<{
    reviews: ApprovalReview[];
    app_reviews: Array<{ id: string; label: string }>;
    system_reviews: Array<{ id: string }>;
  }>('/api/approvals/reviews');
}

export function denyApproval(review: ApprovalReview, check: CheckComputer) {
  return approvalPost(`/api/approvals/${encodeURIComponent(review.id)}/decision`, {
    revision: review.revision,
    choice: 'deny',
  }, check);
}

export function getPhoneApprovals(send = request) {
  return send<{
    phones: Array<{ id: string }>;
    enrollment: { id: string; status: 'pending' | 'completed' | 'cancelled' | 'expired' } | null;
  }>('/api/phone-approvals');
}

export function enrollPhone(body: { name: string; public_key: string; method: string; code_version: 2 }, send: typeof request) {
  return send<{ id: string; expires_at: number }>('/api/phone-approvals', {
    method: 'POST', body: JSON.stringify(body),
  });
}

export function removePhone(id: string, send = request) {
  return send(`/api/phone-approvals/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function challengeApproval(review: ApprovalReview, choice: SignedChoice, phone: string, check: CheckComputer) {
  return approvalPost<ApprovalChallenge>('/api/phone-approvals/challenge', {
    id: review.id,
    revision: review.revision,
    choice,
    phone,
    statement_version: 2,
  }, check);
}

export function signApproval(challenge: string, signature: string, check: CheckComputer) {
  return approvalPost('/api/phone-approvals/sign', { challenge, signature }, check);
}

// ── Notifications ────────────────────────────────────────────────────────

export interface YuNotification {
  id: string;
  title?: string | null;
  body: string;
  kind: string;
  severity: string;
  state: string;
  created_at_ms: number;
  session_id?: string | null;
  task_id?: string | null;
}

export function getNotifications() {
  return request<{ cursor: number; notifications: YuNotification[] }>('/api/notifications');
}

export function markAllNotificationsRead() {
  return post('/api/notifications/read-all');
}

// ── Apps ─────────────────────────────────────────────────────────────────

const appViews = new Map<string, string>();

async function openApp(appId: string): Promise<string> {
  const resp = await post<{ status: string; view_id?: string; error?: string }>(
    `/api/apps/${encodeURIComponent(appId)}/open`,
  );
  if (resp.status !== 'ready' || !resp.view_id) {
    throw new Error(
      resp.status === 'review_required'
        ? `Open the ${appId} app on your computer to approve it first.`
        : resp.error || `Could not open the ${appId} app`,
    );
  }
  appViews.set(appId, resp.view_id);
  return resp.view_id;
}

/** Call a tool of an installed App and return the JSON payload of its result. */
export async function appCall<T>(appId: string, tool: string, args: Record<string, unknown> = {}): Promise<T> {
  const call = async (viewId: string) => {
    const resp = await post<{ result: { content?: Array<{ type: string; text?: string }>; isError?: boolean } }>(
      `/api/apps/${encodeURIComponent(appId)}/call`,
      { view_id: viewId, tool, arguments: args },
    );
    const text = resp.result?.content?.find((c) => c.type === 'text')?.text ?? '';
    let data: any = {};
    try {
      data = JSON.parse(text);
    } catch {
      if (resp.result?.isError) throw new Error(text || 'App call failed');
    }
    if (resp.result?.isError || data?.error) throw new Error(String(data?.error ?? text));
    return data as T;
  };
  const cached = appViews.get(appId);
  if (cached) {
    try {
      return await call(cached);
    } catch (err) {
      // The view may have expired with the server or the token; reopen once.
      appViews.delete(appId);
      if (!(err instanceof Error) || !/view|Web App/i.test(err.message)) throw err;
    }
  }
  return call(await openApp(appId));
}

export function resetAppViews() {
  appViews.clear();
}
