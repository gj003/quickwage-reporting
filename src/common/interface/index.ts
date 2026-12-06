import {
  EmployeePayrollCalculation,
  SettlementAllocation,
  SettlementAudit,
  SettlementDeductionRecovery,
  SettlementLine,
  SettlementRecoveryRecord,
  SettlementRemovedEntry,
  SettlementSectionState,
} from '../classes';
import { ReviewerAssociationType } from '../enum';

export interface ShifTime {
  start: string;
  end: string;
}

interface EmailAttachmentParam {
  filename: string;
  content: Buffer | string;
  contentType?: string;
}

export interface EmailParams {
  to: string[];
  subject: string;
  html: string;
  cc?: string[];
  bcc?: string[];
  attachments?: EmailAttachmentParam[];
}

export interface JwtPayload {
  sub: string; // user id
  companyId: string; // original company
  roles: any[];
  impersonatedCompanyId?: string; // new company scope
  impersonationMode?: 'impersonate';
}

export interface CalibrationBucketSummary {
  top: number;
  core: number;
  developmentNeeded: number;
}

export interface WallPollOption {
  id: string;
  text: string;
}

export interface PortalTaskDocumentMetadata {
  file_name: string;
  mime_type: string;
  size: number;
}

export interface PortalTaskStoredDocument extends PortalTaskDocumentMetadata {
  storage_reference: string;
}

export interface CandidatePortalStoredDocument extends PortalTaskStoredDocument {
  portal_document_id: string;
  uploaded_at: string;
}

export interface PortalTaskStoredSubmission {
  document?: PortalTaskStoredDocument;
  form_data?: Record<string, unknown>;
}

export interface SettlementSnapshot {
  deduction_recoveries?: SettlementDeductionRecovery[];
  finalized_on?: string;
  recoveries?: SettlementRecoveryRecord[];
  removed_one_time_entries?: SettlementRemovedEntry[];
  additional_settlement?: boolean;
  sections?: Record<string, SettlementSectionState>;
  base_calculation: EmployeePayrollCalculation;
  lines: SettlementLine[];
  allocations: SettlementAllocation[];
  mode: string;
  audit: SettlementAudit[];
}

export { JobVersionDefinition } from '../classes';

export interface ReviewerBlockSnapshot {
  type: ReviewerAssociationType;
  timelineDays: number;
  required: boolean;
  order: number;
}
