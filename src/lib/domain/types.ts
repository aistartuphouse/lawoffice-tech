export type AIProviderName =
  | "auto"
  | "gemini"
  | "openai"
  | "anthropic"
  | "deterministic";

export type UserRole = "client" | "attorney" | "staff" | "admin";

export type AttorneyWorkspaceTab = "packet" | "memo" | "evidence" | "drafts";

export type ChatDefaultState = "closed" | "compact" | "expanded";
export type CalendarViewMode = "month" | "week" | "agenda" | "year";
export type CalendarDateScope = "all" | "deadlines_only";
export type CalendarDensityMode = "detailed" | "compact";

export type ThemeChoice = "midnight" | "charcoal" | "light";
export type CaseColor = "blue" | "teal" | "green" | "plum" | "copper" | "slate";

export interface UserPreferences {
  defaultShowTextLayer?: boolean;
  /** Emails when Steve has something waiting. Off until the person turns it on. */
  steveEmailReminders?: boolean;
  compactMode?: boolean;
  sidebarPinned?: boolean;
  reducedMotion?: boolean;
  defaultAttorneyTab?: AttorneyWorkspaceTab;
  defaultTimelineOrder?: "asc" | "desc";
  defaultShowUndatedInTimeline?: boolean;
  defaultChatState?: ChatDefaultState;
  defaultDraftVisibility?: "shared" | "attorney_only";
  calendarView?: CalendarViewMode;
  calendarWeekStartsOn?: 0 | 1;
  calendarDensity?: CalendarDensityMode;
  calendarScope?: CalendarDateScope;
  calendarShowCompleted?: boolean;
  calendarShowWeekends?: boolean;
  /** Alerts already opened in Messages, by id. */
  seenAlerts?: string[];
  /** Colours of the signed-in screens. Midnight when unset. */
  theme?: ThemeChoice;
  /** Steve only speaks up about dates and urgent items. */
  steveQuiet?: boolean;
  /** Cases kept at the front of My Cases, by id. */
  pinnedCases?: string[];
  /** The colour a person gave a case, by case id. */
  caseColors?: Record<string, CaseColor>;
}

export type OAuthProviderId =
  | "google"
  | "microsoft"
  | "apple"
  | "github"
  | "linkedin";

export interface OAuthProviderPublicInfo {
  id: OAuthProviderId;
  name: string;
  configured: boolean;
  mockAvailable: boolean;
  enabled: boolean;
  envHint: string;
  /** Kept only for people who already use it. */
  retired?: boolean;
  /** Shown while developing only: what is missing before the button works. */
  setupHint?: string;
}

export interface LinkedOAuthAccount {
  id: string;
  provider: OAuthProviderId;
  providerEmail?: string;
  providerName?: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface UserAccount {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  organization?: string;
  phone?: string;
  address?: string;
  avatarDataUrl?: string;
  preferences?: UserPreferences;
  hasPassword?: boolean;
  isActive: boolean;
  /** Extra oversight rights, granted outside the app. Never implied by role. */
  isSuperAdmin?: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

export interface SecurityAuditLog {
  id: string;
  userId?: string;
  eventType: string;
  targetMatterId?: string;
  targetUserId?: string;
  detail: string;
  previousValue?: string;
  newValue?: string;
  result?: "success" | "denied" | "failed";
  actorEmail?: string;
  targetEmail?: string;
  matterTitle?: string;
  createdAt: string;
}

export type ActiveProviderId =
  | "gemini"
  | "openai"
  | "anthropic"
  | "deterministic";

export type MatterStage =
  | "triage"
  | "escalated_urgent"
  | "conflict_review"
  | "uploaded_processing"
  | "attorney_review"
  | "client_clarification"
  | "accepted"
  | "declined";

export type UrgencyLevel = "normal" | "high" | "critical_deadline";

export type ConflictStatus = "clear" | "potential_conflict" | "conflict_confirmed";

export type IngestionStatus =
  | "pending_ai_scan"
  | "parsed_ok"
  | "ocr_needed"
  | "ocr_completed"
  | "duplicate"
  | "corrupt_unreadable"
  | "unsupported"
  | "ai_scan_failed";

export type DocumentKind =
  | "contract"
  | "correspondence"
  | "invoice_ledger"
  | "demand_notice"
  | "evidence_image"
  | "other";

export type FactCategory =
  | "party"
  | "contract_term"
  | "event"
  | "payment"
  | "notice"
  | "deadline"
  | "damages"
  | "signature";

export type VerificationStatus =
  | "verified_quote"
  | "client_claim_unverified"
  | "unverified_inference"
  /** Quote found, but on text the scan flagged as possibly misread. */
  | "uncertain_scan_quote"
  | "attorney_approved"
  | "attorney_rejected"
  | "needs_client_clarification";

export type DisputeElementKey =
  | "formation"
  | "performance"
  | "notice_and_cure"
  | "breach"
  | "damages_and_caps";

export interface SourceQuoteAnchor {
  documentId: string;
  documentName: string;
  pageNumber: number;
  verbatimQuote: string;
  charStart: number;
  charEnd: number;
  matchConfidence: "exact" | "normalized" | "none";
}

export interface EmailMetadata {
  from?: string;
  to?: string;
  date?: string;
  subject?: string;
  messageId?: string;
}

export interface LegalActionStep {
  priority: "immediate" | "short_term" | "pre_litigation" | "litigation";
  title: string;
  rationale: string;
  actionItems: string[];
}

export interface LegalStrategyPlan {
  executiveThesis: string;
  winningLeverage: string[];
  keyVulnerabilities: string[];
  steps: LegalActionStep[];
}

export type ClientStepPriority = "immediate" | "this_week" | "before_filing" | "ongoing";

export type ClientStepCategory =
  | "deadlines"
  | "preserve_evidence"
  | "notice_cure"
  | "documentation"
  | "counsel_prep"
  | "settlement";

export interface ClientNextStep {
  id: string;
  priority: ClientStepPriority;
  category: ClientStepCategory;
  title: string;
  whyItMatters: string;
  checklist: string[];
  dueDate?: string;
  completed?: boolean;
}

export type DeadlineKind =
  | "hard_deadline"
  | "cure_window"
  | "response_due"
  | "hearing"
  | "filing"
  | "payment_due"
  | "custom";

export type DeadlineEntryType =
  | "official"
  | "client_personal"
  | "client_suggestion";

export type DeadlineSuggestionStatus =
  | "pending_review"
  | "approved"
  | "declined";

export interface MatterDeadline {
  id: string;
  matterId: string;
  title: string;
  dueDate: string;
  kind: DeadlineKind;
  priority: "critical" | "high" | "normal";
  description?: string;
  completed: boolean;
  source: "intake" | "ai" | "user";
  entryType?: DeadlineEntryType;
  suggestionStatus?: DeadlineSuggestionStatus;
  createdByUserId?: string;
  attorneyResponseNote?: string;
  relatedFactId?: string;
  createdAt: string;
}

export type ChatFileFormat = "pdf" | "docx" | "txt" | "csv" | "ics";

/** Something Steve sent: a file he made, or one already on the case. */
export interface ChatAttachment {
  id: string;
  name: string;
  /** Set for a file he made. */
  format?: ChatFileFormat;
  /** What the file is built from. Stays on the server. */
  content?: string;
  /** A legal paper an attorney has to review first. */
  draft?: boolean;
  /** Set for a file already on the case. */
  documentId?: string;
}

export interface MatterChatMessage {
  id: string;
  matterId: string;
  userId: string;
  role: "user" | "assistant";
  content: string;
  citations?: SourceQuoteAnchor[];
  attachments?: ChatAttachment[];
  createdAt: string;
}

/** Assessment of who the opposing party / counterparty is. */
export interface OpposingPartyAssessment {
  name: string;
  aliases: string[];
  /** Who decided: the AI model, the built-in rules, or a person. */
  source: "ai" | "rules" | "user";
  confidence: "high" | "medium" | "low";
  rationale: string;
  /** Quotes the identification rests on, each verified against the uploaded pages. */
  evidence: SourceQuoteAnchor[];
  provider?: ActiveProviderId;
  decidedAt: string;
  decidedBy?: string;
}

/** Which side of the dispute the client is on. */
export type ClientRole = "plaintiff" | "defendant" | "undetermined";

export interface ClientRoleAssessment {
  role: ClientRole;
  /** Who decided: the AI model, the built-in rules (no AI key), or a person. */
  source: "ai" | "rules" | "user";
  confidence: "high" | "medium" | "low";
  rationale: string;
  /** Quotes the decision rests on, each verified against the uploaded pages. */
  evidence: SourceQuoteAnchor[];
  provider?: ActiveProviderId;
  decidedAt: string;
  decidedBy?: string;
}

export interface Matter {
  id: string;
  title: string;
  /** "user" once someone has named the case; until then the title follows the facts. */
  titleSource?: "auto" | "user";
  /** Firm reference such as MAT-26084. Not a court number. */
  caseNumber?: string;
  /** Only ever what someone entered from the court's own paperwork. */
  docketNumber?: string;
  courtName?: string;
  clientName: string;
  clientEmail: string;
  opposingParty: string;
  opposingAliases: string[];
  jurisdiction: string;
  disputeType: string;
  claimedAmountCents?: number;
  hardDeadlineDate?: string;
  hardDeadlineReason?: string;
  clientSummary: string;
  stage: MatterStage;
  urgency: UrgencyLevel;
  conflictStatus: ConflictStatus;
  conflictNotes?: string;
  engagementAcknowledged: boolean;
  extractionProvider: string;
  governingLaw?: string;
  venueOrArbitration?: string;
  curePeriodDays?: number;
  liabilityCapCents?: number;
  legalPlan?: LegalStrategyPlan;
  clientNextSteps?: ClientNextStep[];
  clientRole?: ClientRoleAssessment;
  opposingPartyAssessment?: OpposingPartyAssessment;
  ownerUserId?: string;
  isSample: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UploadedDocument {
  id: string;
  matterId: string;
  filename: string;
  relativePath?: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  docKind: DocumentKind;
  ingestionStatus: IngestionStatus;
  statusNote?: string;
  duplicateOfDocId?: string;
  pageCount: number;
  unreadablePages?: number[];
  ocrPages?: number[];
  originalPath?: string;
  storagePath: string;
  uploadedAt: string;
  /** Why this file matters, when a person has written it. */
  description?: string;
  /** The earlier version this file replaces. The earlier file is kept. */
  replacesDocumentId?: string;
}

export type PageReadabilityStatus =
  | "parsed_ok"
  | "ocr_completed"
  | "partial_artifacts"
  | "unreadable";

export interface UncertainLineWarning {
  snippet: string;
  reason: string;
  confidence?: "low" | "medium";
}

export interface DocumentPage {
  id: string;
  documentId: string;
  pageNumber: number;
  textContent: string;
  readabilityStatus?: PageReadabilityStatus;
  uncertainSegments?: UncertainLineWarning[];
  emailMeta?: EmailMetadata;
}

export interface ExtractedFact {
  id: string;
  matterId: string;
  category: FactCategory;
  elementKey?: DisputeElementKey;
  title: string;
  summary: string;
  eventDate?: string;
  amountCents?: number;
  sourceType: "primary_document" | "client_narrative" | "ai_inference";
  verificationStatus: VerificationStatus;
  anchor?: SourceQuoteAnchor;
  attorneyNote?: string;
  createdAt: string;
}

export interface DisputeElementAssessment {
  id: string;
  matterId: string;
  elementKey: DisputeElementKey;
  label: string;
  status: "supported" | "partial_or_disputed" | "missing_evidence";
  summary: string;
  supportingFactIds: string[];
  missingDetails: string[];
}

export interface ContradictionFlag {
  id: string;
  matterId: string;
  severity: "critical" | "warning" | "info";
  title: string;
  description: string;
  relatedFactIds: string[];
  resolved: boolean;
}

export interface ClarificationQuestion {
  id: string;
  matterId: string;
  question: string;
  reason: string;
  relatedFactId?: string;
  status: "pending" | "answered" | "dismissed";
  clientAnswer?: string;
  answeredAt?: string;
}

export interface AuditEvent {
  id: string;
  matterId: string;
  actor: "system" | "client" | "ai_pipeline" | "attorney";
  action: string;
  detail: string;
  createdAt: string;
}

export interface PilotStageTiming {
  id: string;
  matterId: string;
  stage: "client_triage" | "ai_pipeline" | "attorney_review" | "client_clarification";
  durationMs: number;
  actor: "client" | "system" | "attorney";
  notes?: string;
  recordedAt: string;
}

export interface CoverageSummary {
  totalFiles: number;
  parsedOk: number;
  ocrCompleted: number;
  pendingAiScan: number;
  ocrNeeded: number;
  duplicates: number;
  unreadableOrUnsupported: number;
}

export interface TrustMetrics {
  coverage: CoverageSummary;
  totalFacts: number;
  verifiedQuoteFacts: number;
  attorneyApprovedFacts: number;
  attorneyRejectedFacts: number;
  unverifiedInferenceFacts: number;
  clientClaimFacts: number;
  provenancePassRate: number;
  unresolvedContradictions: number;
  pendingClarifications: number;
  /** Every question asked so far, answered or not. */
  totalClarifications: number;
}

export type TimelineEntryStatus = "pending_review" | "accepted" | "declined";

export interface TimelineEntry {
  id: string;
  matterId: string;
  /** A new event, or a proposed correction to an existing one. */
  kind: "event" | "correction";
  targetFactId?: string;
  title: string;
  description: string;
  eventDate?: string;
  status: TimelineEntryStatus;
  createdByUserId: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
  reviewedAt?: string;
  responseNote?: string;
}

export interface ClientStatement {
  id: string;
  matterId: string;
  userId: string;
  questionKey: string;
  question: string;
  response: string;
  status: "unverified" | "reviewed";
  createdAt: string;
}

export type WorkItemKind =
  | "interrogatories"
  | "missing_documents"
  | "questionnaire"
  | "discovery"
  | "signature"
  | "attorney_review"
  | "review_complaint"
  | "approve_demand_letter"
  | "confirm_venue"
  | "review_client_responses"
  | "verify_evidence"
  | "confirm_deadlines"
  | "approve_delivery";

/** "overdue" is worked out from the due date, never stored. */
export type WorkItemStatus =
  | "pending"
  | "in_progress"
  | "awaiting_client"
  | "awaiting_attorney"
  | "completed";

export interface WorkItem {
  id: string;
  matterId: string;
  kind: WorkItemKind;
  title: string;
  detail: string;
  status: WorkItemStatus;
  dueDate?: string;
  refType?: "draft" | "document" | "fact" | "deadline";
  refId?: string;
  createdByUserId?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CaseMessage {
  id: string;
  matterId: string;
  senderUserId: string;
  senderName: string;
  senderRole: UserRole;
  body: string;
  attachments: Array<{ id: string; filename: string }>;
  createdAt: string;
}

export interface MatterAnalysisJob {
  running: true;
  phase: string;
  startedAt: string;
  queuedRuns: number;
  needsContinuation?: boolean;
  stalled?: boolean;
  stallRetries?: number;
}

export interface MatterOwnerSummary {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  organization?: string;
}

/** A client account linked to a matter through matter ownership or sharing. */
export interface LinkedClient {
  id: string;
  fullName: string;
  email: string;
}

/** Account details an attorney or staff member may see for their own client. */
export interface ClientProfile extends LinkedClient {
  avatarDataUrl?: string;
  isActive: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

/** A client's request to let an attorney see their case. */
export interface ShareRequest {
  id: string;
  matterId: string;
  caseTitle: string;
  requestedByUserId: string;
  requestedByName: string;
  attorneyEmail: string;
  note: string;
  status: "pending" | "approved" | "declined" | "cancelled";
  createdAt: string;
  decidedAt?: string;
}

export interface MatterQueueItem {
  matter: Matter;
  /** Sent to attorneys and staff only. Empty when no client account is linked. */
  clients?: LinkedClient[];
  metrics: TrustMetrics;
  totalAttorneyReviewMs: number;
  totalPipelineMs: number;
  pendingDeadlineSuggestions?: number;
  upcomingDeadlines?: number;
  nextDeadlineDate?: string;
  analysisJob?: MatterAnalysisJob;
  owner?: MatterOwnerSummary;
}

export interface MatterWorkspace {
  matter: Matter;
  documents: UploadedDocument[];
  pagesByDocument: Record<string, DocumentPage[]>;
  facts: ExtractedFact[];
  elements: DisputeElementAssessment[];
  contradictions: ContradictionFlag[];
  questions: ClarificationQuestion[];
  auditEvents: AuditEvent[];
  timings: PilotStageTiming[];
  deadlines?: MatterDeadline[];
  drafts?: LegalDraft[];
  /** Events and corrections people have added to the timeline. */
  timelineEntries?: TimelineEntry[];
  /** Answers clients gave Steve, word for word. Unverified until counsel checks. */
  clientStatements?: ClientStatement[];
  /** Requests and reviews with a completion state. */
  workItems?: WorkItem[];
  metrics: TrustMetrics;
  /** Present while a background AI scan/analysis is running or queued. */
  analysisJob?: MatterAnalysisJob;
}

export type LegalDraftTaskType =
  | "objective_memorandum"
  | "persuasive_brief"
  | "persuasive_demand_letter"
  | "opinion_letter"
  | "persuasive_memorandum"
  | "draft_agreement_contract"
  | "draft_closing_argument"
  | "draft_will"
  | "draft_causes_of_action"
  | "draft_findings_conclusions"
  | "draft_interrogatories"
  | "draft_complaint"
  | "attorney_case_memo";

export type LegalDraftFormatStyle =
  | "court_filing"
  | "memo_header"
  | "letterhead"
  | "instrument";

export type LegalDraftExportFormat = "pdf" | "docx" | "txt";

export interface LegalDraftMetadata {
  courtName?: string;
  caseNumber?: string;
  captionPlaintiff?: string;
  captionDefendant?: string;
  judgeOrRecipient?: string;
  authorName?: string;
  authorTitle?: string;
  firmOrOrg?: string;
  recipientName?: string;
  recipientAddress?: string;
  deliveryMethod?: string;
  documentDate?: string;
  customInstructions?: string;
}

export interface LegalDraftSection {
  id: string;
  heading: string;
  body: string;
}

export interface LegalDraft {
  id: string;
  matterId: string;
  taskType: LegalDraftTaskType;
  title: string;
  formatStyle: LegalDraftFormatStyle;
  metadata: LegalDraftMetadata;
  sections: LegalDraftSection[];
  citations: SourceQuoteAnchor[];
  providerUsed: ActiveProviderId;
  status: "draft" | "ready_for_submission";
  approvedByUserId?: string;
  approvedAt?: string;
  createdByUserId?: string;
  visibility: "attorney_only" | "shared";
  createdAt: string;
  updatedAt: string;
}

