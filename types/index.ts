// ─── Chat Types ───

import type { ImageAttachment } from '../hooks/useImagePicker';

export type { ImageAttachment };

export interface ToolCallStatus {
  toolName: string;
  callId?: string;
  displayName: string;
  kind?: 'tool' | 'agent';
  status: 'running' | 'completed' | 'failed';
  resultPreview?: string;
  durationMs?: number;
}

export interface PlanInfo {
  goal: string;
  steps: Array<Record<string, unknown>>;
  planText: string;
}

export interface ExecutionMeta {
  durationMs?: number;
  turns?: number;
  toolCallsCount?: number;
  tokenUsage?: { input_tokens: number; output_tokens: number };
}

export interface WaitingState {
  type: 'approval' | 'input';
  agentName?: string;
  actionSummary?: string;
  details?: string | Record<string, unknown>;
  options?: string[];
}

export interface Message {
  id: string;
  serverId?: number;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  agentType?: string;
  status: 'sending' | 'streaming' | 'complete' | 'error';
  toolCalls?: ToolCallStatus[];
  plan?: PlanInfo;
  executionMeta?: ExecutionMeta;
  waitingState?: WaitingState;
  attachments?: ImageAttachment[];
  metadata?: Record<string, unknown>;
}

// ─── Activity Labels ───
// Maps backend tool/agent names to user-friendly status descriptions.

export const ACTIVITY_LABELS: Record<string, string> = {
  // Email
  search_emails: 'Searching emails',
  send_email: 'Sending email',
  reply_email: 'Replying to email',
  delete_emails: 'Deleting emails',
  archive_emails: 'Archiving emails',
  mark_as_read: 'Marking as read',
  // Calendar
  query_events: 'Checking calendar',
  create_event: 'Creating event',
  update_event: 'Updating event',
  delete_event: 'Deleting event',
  // Tasks & reminders
  query_tasks: 'Checking tasks',
  create_task: 'Creating task',
  update_task: 'Updating task',
  delete_task: 'Deleting task',
  set_reminder: 'Setting reminder',
  manage_reminders: 'Managing reminders',
  // Maps & weather
  search_places: 'Searching places',
  get_directions: 'Getting directions',
  check_air_quality: 'Checking air quality',
  get_weather: 'Checking weather',
  // Travel
  search_flights: 'Searching flights',
  search_hotels: 'Searching hotels',
  // Shipping
  track_shipment: 'Tracking shipment',
  // Smart home
  control_lights: 'Controlling lights',
  control_speaker: 'Controlling speaker',
  // Google Workspace
  google_drive_search: 'Searching Google Drive',
  google_docs_read: 'Reading document',
  google_sheets_read: 'Reading spreadsheet',
  google_docs_create: 'Creating document',
  google_sheets_write: 'Updating spreadsheet',
  // Notion
  notion_search: 'Searching Notion',
  notion_read_page: 'Reading Notion page',
  notion_query_database: 'Querying Notion',
  notion_create_page: 'Creating Notion page',
  notion_update_page: 'Updating Notion page',
  // Briefing
  get_briefing: 'Preparing briefing',
  setup_daily_briefing: 'Setting up daily briefing',
  manage_briefing: 'Managing briefing',
  // Automations (cron)
  cron_status: 'Checking automations',
  cron_list: 'Listing automations',
  cron_add: 'Creating automation',
  cron_update: 'Updating automation',
  cron_remove: 'Removing automation',
  cron_run: 'Running automation',
  cron_runs: 'Checking automation history',
  // Expenses
  log_expense: 'Logging expense',
  query_expenses: 'Checking expenses',
  delete_expense: 'Deleting expense',
  update_expense: 'Updating expense',
  spending_summary: 'Summarizing spending',
  set_budget: 'Setting budget',
  budget_status: 'Checking budget',
  upload_receipt: 'Uploading receipt',
  search_receipts: 'Searching receipts',
  // Web & search
  google_search: 'Searching the web',
  web_fetch: 'Fetching webpage',
  // User info
  get_user_accounts: 'Checking accounts',
  get_user_profile: 'Checking profile',
  get_user_location: 'Checking your location',
  set_location_reminder: 'Setting location reminder',
  // Important dates
  get_important_dates: 'Checking important dates',
  search_important_dates: 'Searching important dates',
  add_important_date: 'Adding important date',
  update_important_date: 'Updating important date',
  delete_important_date: 'Deleting important date',
  get_today_reminders: "Checking today's reminders",
  // Orchestrator internals
  generate_plan: 'Planning',
  complete_task: 'Finishing up',
  // Agents (from agent_start/agent_end SSE events)
  EmailAgent: 'Handling email',
  CalendarAgent: 'Checking calendar',
  TodoAgent: 'Managing tasks',
  MapsAgent: 'Finding places',
  ImageAgent: 'Generating image',
  CloudStorageAgent: 'Accessing cloud storage',
  SmartHomeAgent: 'Controlling smart home',
  CronAgent: 'Managing automations',
  BriefingAgent: 'Preparing briefing',
  ShippingAgent: 'Tracking shipments',
  ExpenseAgent: 'Managing expenses',
  TripPlannerAgent: 'Planning trip',
  GoogleWorkspaceAgent: 'Accessing Google Workspace',
  NotionAgent: 'Working with Notion',
  ImportantDateDigestAgent: 'Checking important dates',
  EmailImportanceAgent: 'Analyzing emails',
  EmailPreferenceAgent: 'Learning email preferences',
  SlackComposioAgent: 'Messaging on Slack',
  GitHubComposioAgent: 'Working with GitHub',
  TwitterComposioAgent: 'Posting on Twitter',
  SpotifyComposioAgent: 'Playing on Spotify',
  YouTubeComposioAgent: 'Browsing YouTube',
  LinkedInComposioAgent: 'Using LinkedIn',
  DiscordComposioAgent: 'Messaging on Discord',
};

export function getActivityLabel(name: string): string {
  if (ACTIVITY_LABELS[name]) return ACTIVITY_LABELS[name];

  for (const [key, label] of Object.entries(ACTIVITY_LABELS)) {
    if (name.toLowerCase().includes(key.toLowerCase())) return label;
  }

  // Fallback: humanize
  return name
    .replace(/Agent$/i, '')
    .replace(/Composio$/i, '')
    .replace(/[-_]/g, ' ')
    .replace(/([A-Z])/g, ' $1')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}
