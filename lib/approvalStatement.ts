import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { AgentOperation, AgentPermission, ApprovalChallenge, ApprovalReview, SignedChoice } from '../services/api';

export type Approval = ApprovalReview | AgentPermission;
export function sameCard(a: Approval | null, b: Approval) {
  return a === b || (!!a && 'session' in a && 'session' in b && a.instance === b.instance);
}

export function approvalVersionProblem(supported: boolean | null) {
  if (supported === null) return 'Could not check the approval version. Reconnect to your computer.';
  if (!supported) return 'Update Yu OS on your computer to approve from this phone.';
}

export const COMPUTER_ONLY = 'Decide on your computer.';
export const TOO_LONG = 'This request is too long to show in full. You can only deny it.';
export const NOT_PENDING = 'This request was already handled or cancelled.';
const UNAVAILABLE = 'The full request is unavailable. Decide on your computer.';

/** For the card, accessibility and unlock prompt only. */
export function approvalText(text: string) {
  return text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    (c) => '\\u{' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + '}');
}

// TextEncoder would silently replace a lone surrogate, changing the bytes we compare.
const text = (value: unknown): value is string => typeof value === 'string' && !/[\ud800-\udfff]/u.test(value);
const within = (value: unknown, limit: number) => text(value) && utf8ToBytes(value).length <= limit;

function readOperation(json: string | null, digest: string, title: string): AgentOperation | null {
  if (typeof json !== 'string' || json.length > 32768 || !text(json)) return null;
  const bytes = utf8ToBytes(json);
  if (bytes.length > 32768 || bytesToHex(sha256(bytes)) !== digest) return null;
  let op: AgentOperation;
  try { op = JSON.parse(json); } catch { return null; }
  if (!op?.tool_call_id || !within(op.tool_call_id, 256) || !within(op.kind, 64) ||
      !within(op.title, 1024) || op.title !== title || !Array.isArray(op.fields) ||
      !op.fields.length || op.fields.length > 256 ||
      !op.fields.every((f) => text(f?.name) && text(f.value) && f.name !== 'content.other')) return null;
  return op;
}

function target({ fields }: AgentOperation) {
  for (const key of ['input.command', 'input.path', 'location']) {
    const field = fields.find((f) => f.name === key);
    if (field) return field.value;
  }
  return fields[0].value;
}

function computerReason(reasons: string[]) {
  const why = [];
  if (reasons.includes('missing_tool_call')) why.push('The tool call ID is missing.');
  if (reasons.includes('missing_details')) why.push('The agent left out the details.');
  if (reasons.includes('unknown_content')) why.push('This phone can’t show this kind of content.');
  if (reasons.includes('too_long')) why.push('The request is too long for this phone.');
  return why.length ? [...why, COMPUTER_ONLY].join(' ') : UNAVAILABLE;
}

export type PermissionEvent = Pick<AgentPermission, 'options' | 'review' | 'review_reason' | 'operation_json' | 'operation_sha256'>
  & { request_id: string; title: string };

export function agentPermission(session: string, event: PermissionEvent): AgentPermission {
  const { review, operation_json, operation_sha256, title } = event;
  const reasons = Array.isArray(event.review_reason) ? event.review_reason : [];
  const options = Array.isArray(event.options) && event.options.every((o) =>
    text(o?.id) && o.id && text(o.kind) && text(o.name)) ? event.options : [];
  const operation = review === 'phone' && Array.isArray(event.review_reason) && !reasons.length
    ? readOperation(operation_json, operation_sha256, title) : null;
  const once = options.some((o) => o.kind === 'allow_once') && new Set(options.map((o) => o.id)).size === options.length;
  const unavailable = review === 'none' ? TOO_LONG : review === 'computer' ? computerReason(reasons)
    : !operation ? UNAVAILABLE : !once ? 'The agent didn’t offer Allow once. Decide on your computer.' : undefined;
  return {
    instance: Symbol(), session, id: event.request_id, label: text(title) ? title : 'Permission requested',
    target: operation ? target(operation) : '', choices: unavailable ? [] : ['allow_once'], options,
    review, review_reason: reasons, operation, operation_json: operation ? operation_json : null,
    operation_sha256: text(operation_sha256) ? operation_sha256 : '', unavailable,
  };
}

const yuFields = ['id', 'revision', 'verb', 'label', 'description', 'target', 'reason', 'risk'] as const;
const validDetails = (details: ApprovalReview['details']) =>
  Array.isArray(details) && details.every((d) => text(d?.label) && text(d.value));

function validReview(r: ApprovalReview) {
  return yuFields.every((key) => text(r[key])) && !!r.id && /^[0-9]+$/.test(r.revision) &&
    (r.task_id === null || text(r.task_id)) && validDetails(r.details) &&
    Array.isArray(r.choices) && r.choices.every(text) && r.requires_administrator === false;
}

export function sameReview(a: ApprovalReview, b: Partial<ApprovalReview>) {
  const { details } = b;
  return yuFields.every((key) => a[key] === b[key]) && a.task_id === b.task_id &&
    Array.isArray(details) && a.details.length === details.length &&
    a.details.every((d, i) => d.label === details[i]?.label && d.value === details[i]?.value);
}

/** A poll of the same request must not interrupt an unlock or restore a disallowed choice. */
export function reviewCard(r: ApprovalReview, supported: boolean | null, old?: ApprovalReview): ApprovalReview {
  const unavailable = approvalVersionProblem(supported) ?? (!validReview(r) ? UNAVAILABLE : undefined);
  const card = {
    ...r, label: text(r.label) ? r.label : 'Permission requested',
    target: text(r.target) ? r.target : '', reason: text(r.reason) ? r.reason : '',
    description: text(r.description) ? r.description : '', details: validDetails(r.details) ? r.details : [],
    choices: unavailable ? [] : r.choices, unavailable,
  };
  if (old && sameReview(old, card)) {
    if (old.unavailable === TOO_LONG || old.unavailable === COMPUTER_ONLY) return old;
    if (old.unavailable === unavailable && old.choices.length === card.choices.length &&
        old.choices.every((choice, i) => choice === card.choices[i])) return old;
  }
  return card;
}

/** Validate unpadded base64url, including unused bits, before decoding up to 64 KiB. */
function decodeStatement(encoded: string) {
  if (typeof encoded !== 'string' || encoded.length > Math.ceil(65536 * 4 / 3) || encoded.length % 4 === 1 ||
      !/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  if (btoa(raw).replace(/=+$/, '') !== base64) return null;
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  } catch {
    return null;
  }
}

const STATEMENT_SECONDS = 60;
const CLOCK_SKEW_SECONDS = 5; // Allow a slow phone at issuance only. Never extend expiry.
export function statementTooEarly(expiresAt: number, now: number) {
  return expiresAt - STATEMENT_SECONDS > now + CLOCK_SKEW_SECONDS;
}

/** Only the original encoded statement goes to the native signer. */
export function verifyStatement(
  { challenge, statement }: ApprovalChallenge, card: Approval, choice: SignedChoice, phone: string,
): number | null {
  const s = decodeStatement(statement);
  if (!s || !text(challenge) || !/^[0-9a-fA-F]{32}$/.test(challenge) || s.challenge !== challenge ||
      !text(phone) || !/^ph-[0-9a-fA-F]{32}$/.test(phone) || s.phone !== phone || !text(s.computer) ||
      !Number.isSafeInteger(s.issued_at) || !Number.isSafeInteger(s.expires_at) ||
      s.expires_at - s.issued_at !== STATEMENT_SECONDS || statementTooEarly(s.expires_at, Date.now() / 1000) ||
      !text(s.id) || !s.id || s.id !== card.id || s.choice !== choice ||
      !card.choices.includes(choice) || card.unavailable) return null;
  if ('session' in card) {
    const op = readOperation(card.operation_json, card.operation_sha256, card.label);
    const shown = card.operation;
    if (s.purpose !== 'yuos-phone-agent-permission-v2' || choice !== 'allow_once' ||
        !text(s.session) || !s.session || s.session !== card.session ||
        !card.options.some((o) => o.kind === 'allow_once' && o.id === s.option_id) ||
        card.review !== 'phone' || card.review_reason.length || !op || !shown ||
        s.operation_json !== card.operation_json || s.operation_sha256 !== card.operation_sha256 ||
        card.target !== target(op) || op.kind !== shown.kind || op.title !== shown.title ||
        op.tool_call_id !== shown.tool_call_id || op.fields.length !== shown.fields.length ||
        !op.fields.every((f, i) => f.name === shown.fields[i].name && f.value === shown.fields[i].value)) return null;
  } else if (s.purpose !== 'yuos-phone-approval-v2' || !validReview(card) || !sameReview(card, s) ||
             (choice !== 'allow_once' && choice !== 'allow_session')) return null;
  return s.expires_at;
}
