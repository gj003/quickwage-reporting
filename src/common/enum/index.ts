export enum Gender {
  MALE = 'M',
  FEMALE = 'F',
  OTHER = 'O',
}

export enum AttendanceStatus {
  PENDING = 'PENDING',
  PRESENT = 'PRESENT',
  ABSENT = 'ABSENT',
  ON_LEAVE = 'ON_LEAVE',
  LATE = 'LATE',
  HALF_DAY = 'HALF_DAY',
  LOS = 'LOSS_OF_PAY',
  PTO = 'PAID_TIME_OFF',
  SICK_LEAVE = 'SICK_LEAVE',
  WEEKEND = 'WEEKEND',
  CASUAL_LEAVE = 'CASUAL_LEAVE',
}

export enum CompanyStatus {
  REGISTERED = 'REGISTERED',
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  SUSPENDED = 'SUSPENDED',
  PENDING = 'PENDING',
  DELETED = 'DELETED',
}

export enum Documents {
  ID_PROOF = 'ID_PROOF',
  ADDRESS_PROOF = 'ADDRESS_PROOF',
  BANK_DETAILS = 'BANK_DETAILS',
  EDUCATIONAL_CERTIFICATES = 'EDUCATIONAL_CERTIFICATES',
  EXPERIENCE_CERTIFICATES = 'EXPERIENCE_CERTIFICATES',
  OTHER = 'OTHER',
  AADHAAR_CARD = 'AADHAAR_CARD',
  PAN_CARD = 'PAN_CARD',

  DIGILOCKER_AADHAAR_CARD_USER_IMAGE = 'AADHAAR_CARD_USER_IMAGE',
  DIGILOCKER_AADHAAR_CARD_PDF = 'AADHAAR_CARD_PDF',
  DIGILOCKER_USER_XML = 'DIGILOCKER_USER_XML',
  SELFIE = 'SELFIE',
}

// export enum LoanStatus {
//   PENDING = 'PENDING',
//   APPROVED = 'APPROVED',
//   REJECTED = 'REJECTED',
//   DISBURSED = 'DISBURSED',
//   CLOSED = 'CLOSED',
// }

export enum LoanStatus {
  withdrawal = 'withdrawal',
  repayment = 'repayment',
}

export enum UserStatus {
  REGISTERED = 'REGISTERED',
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  SUSPENDED = 'SUSPENDED',
  PROBATION = 'PROBATION',
}

export enum UserType {
  COMPANY = 'COMPANY',
  EMPLOYEE = 'EMPLOYEE',
  QUICKWAGE = 'QUICKWAGE',
  NBFC = 'NBFC',
  CONTRACT = 'CONTRACT',
}

export enum ShiftType {
  DAY = 'DAY',
  NIGHT = 'NIGHT',
  ROTATIONAL = 'ROTATIONAL',
  FLEXI = 'FLEXI',
}

export enum ShiftBoardStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export enum WeeklyOffPattern {
  SUNDAY = 'SUNDAY',
  SATURDAY = 'SATURDAY',
  SATURDAY_SUNDAY = 'SATURDAY_SUNDAY',
  ALTERNATE_SATURDAY = 'ALTERNATE_SATURDAY',
  ROTATIONAL = 'ROTATIONAL',
}

export enum FlowStages {
  BASIC_DETAIL = 'BASIC_DETAIL',
  AADHAAR_CARD = 'AADHAAR_CARD',
  PAN_CARD = 'PAN_CARD',
  LIVENESS_CHECK = 'LIVENESS_CHECK',
  BANK_DETAIL = 'BANK_DETAIL',
  DIGILOCKER = 'DIGILOCKER',
  VKYC = 'VKYC',
}

export enum MaritalStatus {
  SINGLE = 'SINGLE',
  MARRIED = 'MARRIED',
  DIVORCED = 'DIVORCED',
  WIDOWED = 'WIDOWED',
  SEPARATED = 'SEPARATED',
  ENGAGED = 'ENGAGED',
}

export enum LoanStatus {
  WITHDRAWAL = 'WITHDRAWAL',
  REPAYMENT = 'REPAYMENT',
}

export enum SmsTemplateAction {
  // VERIFICATION = 'verificationTemplate',
  // LOGIN_OTP = 'loginOTPTemplate',
  // BASIC_DETAILS = 'basicDetailsTemplate',
  // BASIC_DETAILS_ERROR = 'basicDetailsErrorTemplate',
  // KYC_VERIFICATION = 'kycVerificationTemplate',
  // KYC_VERIFICATION_ERROR = 'kycVerificationErrorTemplate',
  // BANK_DETAILS = 'bankDetailsTemplate',
  // BANK_DETAILS_ERROR = 'bankDetailsErrorTemplate',
  TRANSACTION_OTP = 'transactionOTPTemplate',
  // TRANSACTION_OTP_ERROR = 'transactionOTPErrorTemplate',
  // SUCCESS_TRANSACTION = 'successTransactionTemplate',
}

export enum OrganizationIndustryType {
  TECHNOLOGY = 'TECHNOLOGY',
  FINANCE = 'FINANCE',
  HEALTHCARE = 'HEALTHCARE',
  MANUFACTURING = 'MANUFACTURING',
  RETAIL = 'RETAIL',
  EDUCATION = 'EDUCATION',
  OTHER = 'OTHER',
}

export enum TransactionStatus {
  PENDING = 'PENDING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  REFUNDED = 'REFUNDED',
}

export enum VerificationType {
  AADHAAR_CARD = 'AADHAAR_CARD',
  PAN_CARD = 'PAN_CARD',
  CREDIT_REPORT = 'CREDIT_REPORT',
  PAN_AADHAR_LINK = 'PAN_AADHAR_LINK',
  FACE_MATCH = 'FACE_MATCH',
  LIVENESS_CHECK = 'LIVENESS_CHECK',
  NAME_MATCH_SCORE = 'NAME_MATCH_SCORE',
  DOB_MATCH_SCORE = 'DOB_MATCH_SCORE',
  PENNY_DROP = 'PENNY_DROP',
  DIGILOCKER_USER_DATA = 'DIGILOCKER_USER_DATA',
}

export enum AddressTypeEnum {
  USER = 'USER',
  COMPANY = 'COMPANY',
}

export enum LeavePlanAppliesToType {
  ALL = 'ALL',
  SPECIFIC = 'SPECIFIC',
}

export enum LeaveDisplayFormatType {
  HOURS = 'HOURS',
  DAYS = 'DAYS',
}

export enum AttendanceDetailsDisplayType {
  LIST = 'LIST',
  CALENDAR = 'CALENDAR',
  BOTH = 'BOTH',
}

export enum AttendanceHourFormatType {
  HOUR_12 = '12_HOURS',
  HOUR_24 = '24_HOURS',
}

export enum AttendanceWorkHoursDisplayType {
  ONLY_GROSS = 'ONLY_GROSS',
  BOTH_GROSS_AND_EFFECTIVE = 'BOTH_GROSS_AND_EFFECTIVE',
}

export enum AttendanceTimeEntriesDisplayType {
  FIRST_AND_LAST_PUNCH = 'FIRST_AND_LAST_PUNCH',
  ALL = 'ALL',
}

export enum AttendanceCaptureScheme {
  BIOMETRIC = 'BIOMETRIC',
  MOBILE_APP = 'MOBILE_APP',
  WEB_CHECKIN = 'WEB_CHECKIN',
}

export enum AttendanceTrackingPolicy {
  STRICT = 'STRICT',
  STANDARD = 'STANDARD',
  FLEXIBLE = 'FLEXIBLE',
}

export enum OvertimePolicy {
  DISABLED = 'DISABLED',
  STANDARD_OT = 'STANDARD_OT',
  DOUBLE_RATE = 'DOUBLE_RATE',
}

export enum PayrollTimeSource {
  ATTENDANCE = 'ATTENDANCE',
  TIMESHEET = 'TIMESHEET',
}

export enum RolePermissionType {
  VIEW_ATTENDANCE = 'VIEW_ATTENDANCE',
  APPLY_ATTENDANCE_ADJUSTMENT = 'APPLY_ATTENDANCE_ADJUSTMENT',
  APPROVE_ATTENDANCE_ADJUSTMENT = 'APPROVE_ATTENDANCE_ADJUSTMENT',
  APPLY_WFH_OD = 'APPLY_WFH_OD',
  APPROVE_WFH_OD = 'APPROVE_WFH_OD',
  CANCEL_WFH_OD = 'CANCEL_WFH_OD',
  APPLY_PARTIAL_DAY = 'APPLY_PARTIAL_DAY',
  APPROVE_PARTIAL_DAY = 'APPROVE_PARTIAL_DAY',
  OVERTIME_REQUESTS = 'OVERTIME_REQUESTS',
  APPROVE_REMOTE_CLOCK_IN = 'APPROVE_REMOTE_CLOCK_IN',
  MANAGE_ATTENDANCE = 'MANAGE_ATTENDANCE',
  ASSIGN_SHIFTS = 'ASSIGN_SHIFTS',
  MANAGE_SHIFTS = 'MANAGE_SHIFTS',
  MANAGE_PENALIZATION_POLICY = 'MANAGE_PENALIZATION_POLICY',
  MANAGE_TIME_TRACKING_POLICY = 'MANAGE_TIME_TRACKING_POLICY',
  SHIFT_ROTATION = 'SHIFT_ROTATION',
  HOLIDAY_LIST = 'HOLIDAY_LIST',
  MANAGE_HOLIDAY_LIST = 'MANAGE_HOLIDAY_LIST',
  MANAGE_GEO_LOCATIONS = 'MANAGE_GEO_LOCATIONS',
  DEVICE_CLOCKING_SETTINGS = 'DEVICE_CLOCKING_SETTINGS',
  ATTENDANCE_REPORTS = 'ATTENDANCE_REPORTS',
  DOWNLOAD_ATTENDANCE_REPORTS = 'DOWNLOAD_ATTENDANCE_REPORTS',
  ATTENDANCE_DASHBOARD = 'ATTENDANCE_DASHBOARD',
  VIEW_ASSET_DASHBOARD = 'VIEW_ASSET_DASHBOARD',
  VIEW_ASSET_INVENTORY = 'VIEW_ASSET_INVENTORY',
  ADD_ASSET = 'ADD_ASSET',
  EDIT_ASSET = 'EDIT_ASSET',
  BULK_IMPORT_ASSETS = 'BULK_IMPORT_ASSETS',
  ASSIGN_ASSET = 'ASSIGN_ASSET',
  RECOVER_ASSET = 'RECOVER_ASSET',
  DELETE_ASSET = 'DELETE_ASSET',
  ASSET_REPORTS = 'ASSET_REPORTS',
  MANAGE_ASSET_SETTINGS = 'MANAGE_ASSET_SETTINGS',
  APPROVE_ASSET_REQUEST = 'APPROVE_ASSET_REQUEST',
  VIEW_EXPENSE_DASHBOARD = 'VIEW_EXPENSE_DASHBOARD',
  VIEW_EXPENSE_CLAIM = 'VIEW_EXPENSE_CLAIM',
  ADD_EXPENSE_CLAIM = 'ADD_EXPENSE_CLAIM',
  APPROVE_EXPENSE_CLAIM = 'APPROVE_EXPENSE_CLAIM',
  DELETE_EXPENSE_CLAIM = 'DELETE_EXPENSE_CLAIM',
  ADVANCE_REQUEST = 'ADVANCE_REQUEST',
  APPROVE_ADVANCE = 'APPROVE_ADVANCE',
  EXPENSE_SETTINGS = 'EXPENSE_SETTINGS',
  EXPENSE_CATEGORIES = 'EXPENSE_CATEGORIES',
  DOWNLOAD_REPORTS = 'DOWNLOAD_REPORTS',
  UPDATE_PAYMENT_STATUS = 'UPDATE_PAYMENT_STATUS',
  VIEW_LEAVE_DETAILS = 'VIEW_LEAVE_DETAILS',
  APPLY_LEAVE = 'APPLY_LEAVE',
  APPROVE_LEAVE = 'APPROVE_LEAVE',
  APPROVE_COMP_OFF = 'APPROVE_COMP_OFF',
  CANCEL_LEAVE = 'CANCEL_LEAVE',
  DELETE_LEAVE = 'DELETE_LEAVE',
  LEAVE_REPORTS = 'LEAVE_REPORTS',
  LEAVE_DASHBOARD = 'LEAVE_DASHBOARD',
  MANAGE_LEAVE_PLAN = 'MANAGE_LEAVE_PLAN',
  YEAR_END_LEAVE_PROCESSING = 'YEAR_END_LEAVE_PROCESSING',
  ADJUST_LEAVE_BALANCE = 'ADJUST_LEAVE_BALANCE',
  VIEW_PAYROLL_STATUS = 'VIEW_PAYROLL_STATUS',
  GENERATE_PAYROLL = 'GENERATE_PAYROLL',
  MANAGE_PAY_GROUPS = 'MANAGE_PAY_GROUPS',
  MANAGE_COMPONENTS = 'MANAGE_COMPONENTS',
  TDS_OVERRIDES = 'TDS_OVERRIDES',
  PF_ESI_OVERRIDES = 'PF_ESI_OVERRIDES',
  FORM_16 = 'FORM_16',
  PAYROLL_REPORTS = 'PAYROLL_REPORTS',
  COMPLIANCE_REPORTS = 'COMPLIANCE_REPORTS',
  PAYROLL_AUTOMATION = 'PAYROLL_AUTOMATION',
  PAYROLL_IMPORTS = 'PAYROLL_IMPORTS',
  LOCK_PAYROLL_RUN = 'LOCK_PAYROLL_RUN',
  ROLLBACK_PAYROLL_RUN = 'ROLLBACK_PAYROLL_RUN',
  MANAGE_PAYMENT_BATCHES = 'MANAGE_PAYMENT_BATCHES',
  MANAGE_PAYSLIPS = 'MANAGE_PAYSLIPS',
  MANAGE_TICKETS = 'MANAGE_TICKETS',
  VIEW_REPORTS = 'VIEW_REPORTS',
  MANAGE_SETTINGS = 'MANAGE_SETTINGS',
  EMPLOYEE_FEEDBACK = 'EMPLOYEE_FEEDBACK',
  PRAISES = 'PRAISES',
  INTERNAL_NOTES = 'INTERNAL_NOTES',
  FEEDBACK_SETTINGS = 'FEEDBACK_SETTINGS',
  FEEDBACK_REPORTS = 'FEEDBACK_REPORTS',
  MANAGE_OBJECTIVES = 'MANAGE_OBJECTIVES',
  OKR_PROGRESS = 'OKR_PROGRESS',
  OBJECTIVE_SETTINGS = 'OBJECTIVE_SETTINGS',
  VIEW_EMPLOYEE_DOCUMENTS = 'VIEW_EMPLOYEE_DOCUMENTS',
  ADD_EDIT_DOCUMENTS = 'ADD_EDIT_DOCUMENTS',
  DELETE_DOCUMENTS = 'DELETE_DOCUMENTS',
  DOWNLOAD_DOCUMENTS = 'DOWNLOAD_DOCUMENTS',
  VERIFY_DOCUMENTS = 'VERIFY_DOCUMENTS',
  DOCUMENT_TEMPLATES = 'DOCUMENT_TEMPLATES',
  ORG_DOCUMENTS = 'ORG_DOCUMENTS',
  CREATE_PROJECT = 'CREATE_PROJECT',
  MANAGE_PROJECTS = 'MANAGE_PROJECTS',
  MANAGE_PROJECT_TEAMS = 'MANAGE_PROJECT_TEAMS',
  MANAGE_TASKS = 'MANAGE_TASKS',
  PROJECT_FINANCIALS = 'PROJECT_FINANCIALS',
  PSA_DASHBOARD = 'PSA_DASHBOARD',
  TIMESHEET_MANAGEMENT = 'TIMESHEET_MANAGEMENT',
  APPROVE_TIMESHEETS = 'APPROVE_TIMESHEETS',
  PSA_REPORTS = 'PSA_REPORTS',
  VIEW_HIRING_JOBS = 'VIEW_HIRING_JOBS',
  MANAGE_HIRING_JOBS = 'MANAGE_HIRING_JOBS',
  VIEW_HIRING_CANDIDATES = 'VIEW_HIRING_CANDIDATES',
  MANAGE_HIRING_CANDIDATES = 'MANAGE_HIRING_CANDIDATES',
  UPDATE_HIRING_PIPELINE = 'UPDATE_HIRING_PIPELINE',
  APPROVE_HIRING_DECISIONS = 'APPROVE_HIRING_DECISIONS',
  VIEW_HIRING_INTERVIEWS = 'VIEW_HIRING_INTERVIEWS',
  MANAGE_HIRING_INTERVIEWS = 'MANAGE_HIRING_INTERVIEWS',
  SUBMIT_HIRING_FEEDBACK = 'SUBMIT_HIRING_FEEDBACK',
  VIEW_HIRING_ONBOARDING = 'VIEW_HIRING_ONBOARDING',
  MANAGE_HIRING_ONBOARDING = 'MANAGE_HIRING_ONBOARDING',
  MANAGE_HIRING_OFFERS = 'MANAGE_HIRING_OFFERS',
  MANAGE_HIRING_WORKFLOWS = 'MANAGE_HIRING_WORKFLOWS',
  MANAGE_HIRING_SETTINGS = 'MANAGE_HIRING_SETTINGS',
  MANAGE_HIRING_PERMISSIONS = 'MANAGE_HIRING_PERMISSIONS',
  VIEW_HIRING_DASHBOARD = 'VIEW_HIRING_DASHBOARD',
  VIEW_HIRING_REPORTS = 'VIEW_HIRING_REPORTS',
  EXPORT_HIRING_REPORTS = 'EXPORT_HIRING_REPORTS',
  VIEW_RECRUITMENT = 'VIEW_RECRUITMENT',
  MANAGE_RECRUITMENT = 'MANAGE_RECRUITMENT',
  EXPORT_RECRUITMENT = 'EXPORT_RECRUITMENT',
  APPROVE_RECRUITMENT = 'APPROVE_RECRUITMENT',
  // Legacy permissions retained for backward compatibility
  CREATE = 'CREATE',
  READ = 'READ',
  UPDATE = 'UPDATE',
  DELETE = 'DELETE',
  EXPORT = 'EXPORT',
  APPROVE = 'APPROVE',
  PROCESS_RESIGNATION = 'PROCESS_RESIGNATION',
  PROCESS_TERMINATION = 'PROCESS_TERMINATION',
}

export enum MODULE_NAME {
  CORE_HR = 'CORE_HR',
  ATTENDANCE = 'ATTENDANCE',
  LEAVE = 'LEAVE',
  PAYROLL = 'PAYROLL',
  ASSETS = 'ASSETS',
  EXPENSE = 'EXPENSE',
  HELPDESK = 'HELPDESK',
  PMS = 'PMS',
  PIP = 'PIP',
  SKILLS = 'SKILLS',
  TIMESHEETS_PSA = 'TIMESHEETS_PSA',
  DOCUMENTS = 'DOCUMENTS',
  LEARNING = 'LEARNING',
  RECRUITMENT = 'RECRUITMENT',
  TRAVEL = 'TRAVEL',
  EXIT = 'EXIT',
}

export enum PipStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  ACTIVE = 'ACTIVE',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum PipPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
}

export enum PipConfidentiality {
  PUBLIC = 'PUBLIC',
  RESTRICTED = 'RESTRICTED',
  CONFIDENTIAL = 'CONFIDENTIAL',
}

export enum PipRiskLevel {
  CRITICAL = 'CRITICAL',
  HIGH = 'HIGH',
  MEDIUM = 'MEDIUM',
  LOW = 'LOW',
}

// use for role.entity.ts
export enum RoleAccessScope {
  GLOBAL = 'GLOBAL (ALL EMPLOYES)',
  DEPARTMENT = 'DEPARTMENT LEVEL',
  SELF = 'SELF + DIRECT REPORTS',
}

export enum JobDetailEmpType {
  PERMANENT = 'PERMANENT',
  CONTRACT = 'CONTRACT',
  INTERN = 'INTERN',
}

export enum JobDetailEmpTimeType {
  FULLTIME = 'FULLTIME',
  PARTTIME = 'PARTTIME',
}

export enum ContractWorkerType {
  VENDOR = 'VENDOR',
  FREELANCE = 'FREELANCE',
  CONSULTANT = 'CONSULTANT',
  RETAINER = 'RETAINER',
}

// use for job-listing.entity.ts
export enum JobListingEmploymentType {
  FULLTIME = 'FULLTIME',
  PARTTIME = 'PARTTIME',
  CONTRACT = 'CONTRACT',
  INTERNSHIP = 'INTERNSHIP',
}

export enum JobListingStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  CLOSED = 'CLOSED',
  HOLD = 'HOLD',
  ARCHIVED = 'ARCHIVED',
}

// use for job-listing status-transition actions (publish/pause/resume/close/archive)
export enum JobListingStatusAction {
  PUBLISH = 'PUBLISH',
  PAUSE = 'PAUSE',
  RESUME = 'RESUME',
  CLOSE = 'CLOSE',
  ARCHIVE = 'ARCHIVE',
}

// use for job-listing-collaborator.entity.ts
export enum JobListingCollaboratorStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REVIEWED = 'REVIEWED',
  REJECTED = 'REJECTED',
}

// use for recruitment-requisition.entity.ts
export enum RequisitionStatus {
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  SENT_BACK = 'SENT_BACK',
  CONVERTED = 'CONVERTED',
}

// use for recruitment-requisition.entity.ts (types is a text[] column, values from this enum)
export enum RequisitionType {
  NEW_HIRE = 'NEW_HIRE',
  BACKFILL = 'BACKFILL',
}

// use for recruitment-requisition-approval-level.entity.ts
export enum RequisitionApproverType {
  SPECIFIC_USER = 'SPECIFIC_USER',
  REPORTING_MANAGER = 'REPORTING_MANAGER',
  L2_MANAGER = 'L2_MANAGER',
  DEPARTMENT_HEAD = 'DEPARTMENT_HEAD',
  BUSINESS_UNIT_HEAD = 'BUSINESS_UNIT_HEAD',
  ROLE = 'ROLE',
}

// Stored as varchar by requisition settings. These values describe the
// requester-relative scope used for both creation and normal list visibility.
export enum RequisitionVisibilityScope {
  NO_RESTRICTION = 'NO_RESTRICTION',
  CREATOR_ONLY = 'CREATOR_ONLY',
  BUSINESS_UNIT = 'BUSINESS_UNIT',
  LOCATION = 'LOCATION',
  DEPARTMENT = 'DEPARTMENT',
}

/** Approver types resolved from the requisition creator's manager hierarchy (job_details chain). */
export const HIERARCHY_REQUISITION_APPROVER_TYPES: RequisitionApproverType[] = [
  RequisitionApproverType.REPORTING_MANAGER,
  RequisitionApproverType.L2_MANAGER,
  RequisitionApproverType.DEPARTMENT_HEAD,
  RequisitionApproverType.BUSINESS_UNIT_HEAD,
];

// use for recruitment-requisition-approval-history.entity.ts
export enum RequisitionApprovalAction {
  SUBMITTED = 'SUBMITTED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  SENT_BACK = 'SENT_BACK',
  RESUBMITTED = 'RESUBMITTED',
  LEVEL_SKIPPED = 'LEVEL_SKIPPED',
  JOB_CREATED = 'JOB_CREATED',
  JOB_LINKED = 'JOB_LINKED',
  JOB_REOPENED = 'JOB_REOPENED',
  CLONED = 'CLONED',
}

// use for candidate.entity.ts
export enum CandidateStage {
  SOURCED = 'SOURCED',
  SCREENING = 'SCREENING',
  INTERVIEW = 'INTERVIEW',
  ASSESSMENT = 'ASSESSMENT',
  OFFER = 'OFFER',
  HIRED = 'HIRED',
  REJECTED = 'REJECTED',
}

// use for preboarding.entity.ts
export enum PreboardingOfferType {
  PARTTIME = 'PARTTIME',
  FULLTIME = 'FULLTIME',
  CONTRACT = 'CONTRACT',
  INTERNSHIP = 'INTERNSHIP',
}

export enum PreboardingStatus {
  SELECTED = 'SELECTED',
  OFFER_IN_PROGRESS = 'OFFER_IN_PROGRESS',
  OFFER_APPROVAL = 'OFFER_APPROVAL',
  PREBOARDING = 'PREBOARDING',
  READY_TO_JOIN = 'READY_TO_JOIN',
  PENDING = 'PENDING',
  JOINED = 'JOINED',
  OFFER_DECLINED = 'OFFER_DECLINED',
}

export enum BloodGroup {
  A_POSITIVE = 'A+',
  A_NEGATIVE = 'A-',
  B_POSITIVE = 'B+',
  B_NEGATIVE = 'B-',
  AB_POSITIVE = 'AB+',
  AB_NEGATIVE = 'AB-',
  O_POSITIVE = 'O+',
  O_NEGATIVE = 'O-',
}

export enum RelationType {
  FATHER = 'FATHER',
  MOTHER = 'MOTHER',
  SPOUSE = 'SPOUSE',
  SON = 'SON',
  DAUGHTER = 'DAUGHTER',
  BROTHER = 'BROTHER',
  SISTER = 'SISTER',
  OTHER = 'OTHER',
}

export enum GoalStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  IN_PROGRESS = 'IN_PROGRESS',
  ON_TRACK = 'ON_TRACK',
  AT_RISK = 'AT_RISK',
  COMPLETED = 'COMPLETED',
}

export enum GoalPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
}

export enum GoalKpiType {
  QUANTITATIVE = 'QUANTITATIVE',
  QUALITATIVE = 'QUALITATIVE',
}

export enum GoalSourceType {
  SCRATCH = 'SCRATCH',
  TEMPLATE = 'TEMPLATE',
}

// use for goal-setting.entity.ts — the goal type rows shown in Goal Settings
export enum GoalTypeKey {
  INDIVIDUAL = 'INDIVIDUAL',
  DEPARTMENT = 'DEPARTMENT',
  COMPANY = 'COMPANY',
}

// use for goal-setting.entity.ts — who can manage/create Goals of a given type
export enum GoalManagerRole {
  REPORTING_MANAGER = 'RM',
  MANAGER_OF_MANAGER = 'MO',
  DEPARTMENT_HEAD = 'DH',
  BUSINESS_UNIT_HEAD = 'BH',
  DOTTED_LINE_MANAGER = 'DL',
  SELF = 'S',
}

// use for goal-time-frame.entity.ts — how often a Goal timeframe repeats
export enum GoalCycleFrequency {
  MONTHLY = 'MONTHLY',
  QUARTERLY = 'QUARTERLY',
  YEARLY = 'YEARLY',
}

// use for goal-time-frame.entity.ts — how often reminder nudges go out for
// an active Goal timeframe, shown in the "Add time frame" dialog
export enum GoalTimeFrameReminderFrequency {
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
  NONE = 'NONE',
}

// use for goal-tag.entity.ts — visibility of a single Goal tag, set in the
// "Add tag" dialog
export enum GoalTagVisibility {
  VISIBLE = 'VISIBLE',
  HIDDEN = 'HIDDEN',
}

// use for goal.entity.ts — who can see a single goal, set on the
// create-goal form's "Visibility" field
export enum GoalVisibility {
  EVERYONE = 'EVERYONE',
  TEAM = 'TEAM',
}

export enum CompanyHolidayType {
  PUBLIC = 'PUBLIC',
  COMPANY = 'COMPANY',
  RELIGIOUS = 'RELIGIOUS',
  FLOATING = 'FLOATING',
  REGIONAL = 'REGIONAL',
}

export enum CompanyHolidaySession {
  FIRST_HALF = 'FIRST_HALF',
  SECOND_HALF = 'SECOND_HALF',
}

export enum AttendanceCorrectionStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export enum AttendanceRequestType {
  ADJUSTMENT = 'ADJUSTMENT',
  REGULARISATION = 'REGULARISATION',
  PARTIAL_DAY = 'PARTIAL_DAY',
  WFH = 'WFH',
  ON_DUTY = 'ON_DUTY',
}

export enum AttendancePartialDayType {
  LATE_ARRIVAL = 'LATE_ARRIVAL',
  INTERVENING_TIME_OFF = 'INTERVENING_TIME_OFF',
  LEAVING_EARLY = 'LEAVING_EARLY',
}

export enum WfhPartialDayType {
  FIRST_HALF = 'FIRST_HALF',
  SECOND_HALF = 'SECOND_HALF',
  HOURLY = 'HOURLY',
}

export enum AttendanceApprovalLevelStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export enum AttendanceRequestStatus {
  PENDING = 'PENDING',
  CANCELLED = 'CANCELLED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  AUTO_APPROVED = 'AUTO_APPROVED',
}

export enum AttendanceRequestPunchAction {
  ADD = 'ADD',
  EDIT = 'EDIT',
  DELETE = 'DELETE',
}

export enum AttendancePenalizationStatus {
  ACTIVE = 'ACTIVE',
  VOIDED = 'VOIDED',
}

export enum LeaveType {
  SICK = 'sick',
  CASUAL = 'casual',
  EARNED = 'earned',
  UNPAID = 'unpaid',
  MATERNITY = 'maternity',
  PATERNITY = 'paternity',
  OTHER = 'other',
}

export enum LeaveStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum LeaveDayType {
  FULL = 'FULL',
  FIRST_HALF = 'FIRST_HALF',
  SECOND_HALF = 'SECOND_HALF',
}

export enum BusinessUnitType {
  TECHNOLOGY = 'TECHNOLOGY',
  OPERATIONS = 'OPERATIONS',
  REVENUE = 'REVENUE',
  FINANCE = 'FINANCE',
}

export enum EmployeeVisibilityRuleType {
  ALL_EMPLOYEE = 'ALL_EMPLOYEE',
  REPORTING_MANAGE = 'REPORTING_MANAGE',
  SAME_DEPARTMENT = 'SAME_DEPARTMENT',
  CUSTOM_GROUP = 'CUSTOM_GROUP',
}

export enum EmployeeVisibilityRuleScope {
  DEPARTMENT = 'DEPARTMENT',
  LOCATION = 'LOCATION',
  ROLE = 'ROLE',
  CUSTOM = 'CUSTOM',
}

export enum EmployeeVisibilityRuleWhomCanView {
  ALL_EMPLOYEE = 'ALL_EMPLOYEE',
  SAME_DEPARTMENT = 'SAME_DEPARTMENT',
  SAME_LOCATION = 'SAME_LOCATION',
  DIRECT_REPORTEE = 'DIRECT_REPORTEE',
  CUSTOM = 'CUSTOM',
}

export enum FontSize {
  SMALL = 'SMALL',
  MEDIUM = 'MEDIUM',
  LARGE = 'LARGE',
}

export enum ProfilePhotoPosition {
  LEFT = 'LEFT',
  CENTER = 'CENTER',
  RIGHT = 'RIGHT',
}

export enum LogoPosition {
  TOP_LEFT = 'TOP_LEFT',
  TOP_CENTER = 'TOP_CENTER',
}

export enum CardOrientation {
  PORTRAIT = 'PORTRAIT',
  LANDSCAPE = 'LANDSCAPE',
}

export enum QRLinksTo {
  EMPLOYEE_PROFILE = 'EMPLOYEE_PROFILE',
  CUSTOM_LINK = 'CUSTOM_LINK',
  EMPLOYEE_ID = 'EMPLOYEE_ID',
}

export enum PerformanceReviewType {
  ANNUAL = 'ANNUAL',
  QUARTERLY = 'QUARTERLY',
  HALF_YEARLY = 'HALF_YEARLY',
  CUSTOM = 'CUSTOM',
}

export enum ReviewCycleStatus {
  DRAFT = 'DRAFT',
  CONFIGURED = 'CONFIGURED',
  PUBLISHED = 'PUBLISHED',
  ACTIVE = 'ACTIVE',
  CLOSED = 'CLOSED',
  ARCHIVED = 'ARCHIVED',
}

/** How a person entered a published cycle's participant list. */
export enum ReviewCycleParticipantSource {
  // Selected by the cycle's filters, at publish or by a sync.
  FILTER = 'FILTER',
  // Added by hand after publish.
  MANUAL = 'MANUAL',
}

export enum ReviewCycleParticipantStatus {
  ACTIVE = 'ACTIVE',
  // Kept rather than deleted, so partial review work stays attached to the
  // cycle and the list still answers "who was in it".
  WITHDRAWN = 'WITHDRAWN',
}

export enum ReviewerAssociationType {
  SELF = 'SELF',
  MANAGER = 'MANAGER',
  PEER = 'PEER',
  SUBORDINATE = 'SUBORDINATE',
  HR = 'HR',
  DEPARTMENT_HEAD = 'DEPARTMENT_HEAD',
  BUSINESS_HEAD = 'BUSINESS_HEAD',
}

export enum CalibrationState {
  DRAFT = 'DRAFT',
  SCHEDULED = 'SCHEDULED',
  FINALIZED = 'FINALIZED',
}

export enum AssetCondition {
  BRAND_NEW = 'BRAND_NEW',
  GOOD = 'GOOD',
  FAIR = 'FAIR',
  POOR = 'POOR',
}

export enum AssetStatus {
  ASSIGNED = 'ASSIGNED',
  AVAILABLE = 'AVAILABLE',
  LOST = 'LOST',
  RETURNED = 'RETURNED',
  DAMAGED = 'DAMAGED',
}

export enum AccrualLeaveType {
  MONTHLY = 'monthly',
  QUARTERLY = 'quarterly',
  YEARLY = 'yearly',
  UPFRONT = 'upfront',
}

export enum LeaveTypeApplicableGender {
  MALE = 'male',
  FEMALE = 'female',
  ALL = 'all',
}

export enum LeaveTypeApplicableTo {
  ALL = 'ALL',
  MALE_EMPLOYEE = 'MALE_EMPLOYEE',
  FEMALE_EMPLOYEE = 'FEMALE_EMPLOYEE',
}

export enum TravelApprovalLevel {
  MANAGER = 'MANAGER',
  HR = 'HR',
  FINANCE = 'FINANCE',
}

export enum TravelBookingType {
  FLIGHT = 'FLIGHT',
  TRAIN = 'TRAIN',
  BUS = 'BUS',
  CAB = 'CAB',
  HOTEL = 'HOTEL',
  MULTI = 'MULTI',
}

export enum TravelType {
  DOMESTIC = 'DOMESTIC',
  INTERNATIONAL = 'INTERNATIONAL',
}

export enum TravelUrgencyLevel {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
}

export enum TravelSubmitMode {
  DRAFT = 'DRAFT',
  SUBMIT = 'SUBMIT',
}

export enum EmployeeTravelRequestStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum TravelApprovalStatus {
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export enum EmployeeBulkImportStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

export enum DigilockerTransactionStatus {
  PENDING = 'PENDING',
  COMPLETED = 'COMPLETED',
}

export enum ExpensePeriodEnum {
  DAY = 'day',
  WEEK = 'week',
  MONTH = 'month',
  QUARTER = 'quarter',
  YEAR = 'year',
}

export enum ReceiptRequirementEnum {
  OPTIONAL = 'optional',
  REQUIRED = 'required',
}

export enum LeaveTypeCategory {
  REGULAR = 'REGULAR',
  INCIDENT = 'INCIDENT',
  UNPAID = 'UNPAID',
  COMPOFF = 'COMPOFF',
}

export enum LeavePlanCalendarType {
  CALENDAR_YEAR = 'CALENDAR_YEAR',
  FINANCIAL_YEAR = 'FINANCIAL_YEAR',
}

export enum LeaveTypeAccrualMode {
  YEARLY_QUOTA = 'YEARLY_QUOTA',
  ACCRUAL_RATE = 'ACCRUAL_RATE',
}

export enum LeaveTypeCalculatedIn {
  DAYS = 'DAYS',
  HOURS = 'HOURS',
  MONTHLY = 'MONTHLY',
}

export enum LeaveTypeAccrualFrequencyMode {
  MONTHLY = 'MONTHLY',
  QUARTERLY = 'QUARTERLY',
  HALF_YEARLY = 'HALF_YEARLY',
  ANNUALLY = 'ANNUALLY',
  UPFRONT = 'UPFRONT',
}

export enum LeaveYearEndBalanceRule {
  CARRY_FORWARD_THEN_PAYOUT = 'CARRY_FORWARD_THEN_PAYOUT',
  PAYOUT_THEN_CARRY_FORWARD = 'PAYOUT_THEN_CARRY_FORWARD',
  CARRY_FORWARD_ONLY = 'CARRY_FORWARD_ONLY',
}

export enum ProrationMethodType {
  EXACT = 'EXACT',
  DATE_RANGE = 'DATE_RANGE',
}

export enum PlanApplicabilityCriteriaType {
  DEPARTMENT = 'DEPARTMENT',
  LOCATION = 'LOCATION',
  USER = 'USER',
  ROLE = 'ROLE',
  GRADE = 'GRADE',
  CUSTOM = 'CUSTOM',
}

export type AllowedPlanApplicabilityCriteriaType =
  | PlanApplicabilityCriteriaType.DEPARTMENT
  | PlanApplicabilityCriteriaType.LOCATION
  | PlanApplicabilityCriteriaType.GRADE;

export enum ExitResignationTerminationApprovalType {
  RESIGNATION = 'RESIGNATION',
  TERMINATION = 'TERMINATION',
}

export enum ExitResignationTerminationApprovalCriteriaType {
  ROLE = 'ROLE',
  USER = 'USER',
}

export enum LeaveAccrualFrequency {
  DAILY = 'DAILY',
  MONTHLY = 'MONTHLY',
  QUARTERLY = 'QUARTERLY',
  YEARLY = 'YEARLY',
}

export enum LeaveApproverType {
  REPORTING_MANAGER = 'REPORTING_MANAGER',
  HR_TEAM = 'HR_TEAM',
  CUSTOM = 'CUSTOM',
}

export enum LeaveEscalationType {
  NEXT_MANAGER = 'NEXT_MANAGER',
  HR_TEAM = 'HR_TEAM',
  CUSTOM = 'CUSTOM',
}

export enum LeavePlanPolicyStatus {
  ACTIVE = 'ACTIVE',
  DRAFT = 'DRAFT',
  INACTIVE = 'INACTIVE',
}

export enum LeavePlanPolicyApprovalFlow {
  MANAGER_HR = 'MANAGER_HR',
  MANAGER_DEPT_HR = 'MANAGER_DEPT_HR',
  DIRECT_MANAGER = 'DIRECT_MANAGER',
  HR_ONLY = 'HR_ONLY',
}

export enum LeavePlanPolicyProrationMethod {
  MONTHLY = 'MONTHLY',
  DAILY = 'DAILY',
  NONE = 'NONE',
}

export enum ProbationDurationUnit {
  DAYS = 'DAYS',
  WEEKS = 'WEEKS',
  MONTHS = 'MONTHS',
}

export enum PenalizationDeductionType {
  LOSS_OF_PAY = 'LOSS_OF_PAY',
  PAID_LEAVE = 'PAID_LEAVE',
}

export enum LateArrivalPenaltyBasis {
  INCIDENTS = 'INCIDENTS',
  TOTAL_LATE_HOURS = 'TOTAL_LATE_HOURS',
}

export enum ExemptPeriodType {
  WEEK = 'WEEK',
  MONTH = 'MONTH',
}

export enum NoShowThresholdType {
  EFFECTIVE_HOURS = 'EFFECTIVE_HOURS',
  GROSS_HOURS = 'GROSS_HOURS',
}

export enum SandwichCondition {
  SANDWICHED = 'SANDWICHED',
  FOLLOWED_BY = 'FOLLOWED_BY',
  PRECEDED_BY = 'PRECEDED_BY',
}

export enum TrackingPeriodType {
  DAY = 'DAY',
  WEEK = 'WEEK',
  MONTH = 'MONTH',
  YEAR = 'YEAR',
}

export enum MissingLogsDeductionType {
  PER_DAY = 'PER_DAY',
  IRRESPECTIVE = 'IRRESPECTIVE',
}

export enum PenalizationRuleSection {
  NO_ATTENDANCE = 'NO_ATTENDANCE',
  LATE_ARRIVAL = 'LATE_ARRIVAL',
  WORK_HOURS = 'WORK_HOURS',
  MISSING_LOGS = 'MISSING_LOGS',
}

export enum LeaveLedgerTransactionType {
  ALLOCATED = 'ALLOCATED',
  ACCRUED = 'ACCRUED',
  USED = 'USED',
  REVERSED = 'REVERSED',
  EXPIRED = 'EXPIRED',
  CARRY_FORWARD = 'CARRY_FORWARD',
  ENCASHED = 'ENCASHED',
  MANUAL_ADD = 'MANUAL_ADD',
  MANUAL_DEDUCT = 'MANUAL_DEDUCT',
  CONSUMED = 'CONSUMED',
  PENDING = 'PENDING',
  CREDIT = 'CREDIT',
  DEBIT = 'DEBIT',
  ONBOARDING = 'ONBOARDING',
}

export enum LeaveAllocationSource {
  ONBOARDING = 'ONBOARDING',
  CRON = 'CRON',
  MANUAL = 'MANUAL',
  SYSTEM = 'SYSTEM',
  MIGRATION = 'MIGRATION',
  EMPLOYEE = 'EMPLOYEE',
}

export enum AttendanceRequestWindowType {
  WEEK = 'WEEK',
  MONTH = 'MONTH',
  QUARTER = 'QUARTER',
  HALF_YEAR = 'HALF_YEAR',
  YEAR = 'YEAR',
}

export enum AttendanceTimeTrackingPolicyDetailDaysType {
  WEEK = 'WEEK',
  MONTH = 'MONTH',
  QUARTER = 'QUARTER',
  HALF_YEAR = 'HALF_YEAR',
  YEAR = 'YEAR',
}

export enum AttendancePartialDayLimitType {
  MINUTES = 'MINUTES',
  TIMES = 'TIMES',
  MINUTES_AND_TIMES = 'MINUTES_AND_TIMES',
}

export enum TimeTrackingPolicyType {
  WFH = 'WFH',
  ON_DUTY = 'ON_DUTY',
}

export enum ClockType {
  IN = 'IN',
  OUT = 'OUT',
}

export enum AttendanceTimeTrackingPolicyProrateType {
  JOINING_DATE = 'JOINING_DATE',
  PROBATION_END_DATE = 'PROBATION_END_DATE',
}

export enum SortOrder {
  ASC = 'ASC',
  DESC = 'DESC',
}

export enum LeaveBalanceListSortBy {
  EMPLOYEE_NAME = 'employee_name',
  EMP_ID = 'emp_id',
  DEPARTMENT_NAME = 'department_name',
}

export enum AttandanceTimeTrackingPolicyDenyRemoteWork {
  HOLIDAY = 'HOLIDAY',
  WEEKLY_OFF = 'WEEKLY_OFF',
  HOLIDAY_AND_WEEKLY_OFF = 'HOLIDAY_AND_WEEKLY_OFF',
}

export enum UserLeaveBalanceSortBy {
  FIRST_NAME = 'first_name',
  LAST_NAME = 'last_name',
  EMP_ID = 'empId',
  DEPARTMENT_NAME = 'department_name',
}

export enum ResignRequestStatus {
  PENDING = 'PENDING',
  CANCELLED = 'CANCELLED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export enum TimeTrackingPolicyRuleCriteriaType {
  DEPARTMENT = 'DEPARTMENT',
  WORK_LOCATION = 'WORK_LOCATION',
  WORKER_TYPE = 'WORKER_TYPE',
  DESIGNATION = 'DESIGNATION',
  BUSINESS_UNIT = 'BUSINESS_UNIT',
  JURISDICTION = 'JURISDICTION',
  PROBATION_STATUS = 'PROBATION_STATUS',
}

export enum WorkerTypeValue {
  ALL = 'ALL',
  INTERN = 'INTERN',
  PERMANENT = 'PERMANENT',
  CONTRACT = 'CONTRACT',
}

export enum ProbationStatusValue {
  YES = 'YES',
  NO = 'NO',
}

export enum WeeklyOffLeaveAdjoiningRule {
  BETWEEN_TWO_LEAVE_DAYS = 'BETWEEN_TWO_LEAVE_DAYS',
  RIGHT_BEFORE_LEAVE_DAY = 'RIGHT_BEFORE_LEAVE_DAY',
  RIGHT_AFTER_LEAVE_DAY = 'RIGHT_AFTER_LEAVE_DAY',
  BEFORE_AFTER_OR_BETWEEN = 'BEFORE_AFTER_OR_BETWEEN',
  LEAVE_DAY_BETWEEN_WEEKLY_OFF = 'LEAVE_DAY_BETWEEN_WEEKLY_OFF',
}

export enum YearEndLeaveBalanceAction {
  RESET_TO_ZERO = 'RESET_TO_ZERO',
  ENCASH_ALL = 'ENCASH_ALL',
  CARRY_FORWARD_ALL = 'CARRY_FORWARD_ALL',
  PAY_FIRST_CARRY_FORWARD_REMAINING = 'PAY_FIRST_CARRY_FORWARD_REMAINING',
  CARRY_FORWARD_FIRST_PAY_REMAINING = 'CARRY_FORWARD_FIRST_PAY_REMAINING',
}

export enum LeaveBalanceRoundOffDirection {
  ROUNDED_TO_NEAREST = 'ROUNDED_TO_NEAREST',
  ROUNDED_UP_TO = 'ROUNDED_UP_TO',
  ROUNDED_DOWN_TO = 'ROUNDED_DOWN_TO',
}

export enum LeaveBalanceRoundOffUnit {
  HALF_DAY = 'HALF_DAY',
  FULL_DAY = 'FULL_DAY',
}

export enum ExitSurveyCategory {
  COMPENSATION_AND_BENEFITS = 'COMPENSATION_AND_BENEFITS',
  TEAM_AND_WORK_ENVIRONMENT = 'TEAM_AND_WORK_ENVIRONMENT',
  ORGANISATION_CULTURE = 'ORGANISATION_CULTURE',
  TRIGGER_OR_REASON = 'TRIGGER_OR_REASON',
  OTHERS = 'OTHERS',
}

export enum ExitSurveyFieldType {
  TEXTAREA = 'TEXTAREA',
  RADIO = 'RADIO',
  CHECKBOX = 'CHECKBOX',
  SCALE = 'SCALE',
}

export enum ExitSurveyScaleType {
  SATISFACTION = 'SATISFACTION',
  HAPPINESS = 'HAPPINESS',
  FREQUENCY = 'FREQUENCY',
  DISAGREE_TO_AGREE = 'DISAGREE_TO_AGREE',
  LIKELIHOOD = 'LIKELIHOOD',
}

export enum ExitTaskTrigger {
  BEFORE_LAST_WORKING_DAY = 'BEFORE_LAST_WORKING_DAY',
  ON_LAST_WORKING_DAY = 'ON_LAST_WORKING_DAY',
  AFTER_LAST_WORKING_DAY = 'AFTER_LAST_WORKING_DAY',
  DEPENDENT_ON_ANOTHER_TASK = 'DEPENDENT_ON_ANOTHER_TASK',
}

export enum ExitTaskDueDay {
  BEFORE_LAST_WORKING_DAY = 'BEFORE_LAST_WORKING_DAY',
  ON_LAST_WORKING_DAY = 'ON_LAST_WORKING_DAY',
  AFTER_LAST_WORKING_DAY = 'AFTER_LAST_WORKING_DAY',
  AFTER_COMPLETION_OF_SELECTED_TASK = 'AFTER_COMPLETION_OF_SELECTED_TASK',
}

export enum ExitTaskNotificationOn {
  BEFORE_LAST_WORKING_DAY = 'BEFORE_LAST_WORKING_DAY',
  AFTER_LAST_WORKING_DAY = 'AFTER_LAST_WORKING_DAY',
}

export enum ExitTaskAllocationCriteria {
  DEPARTMENT = 'DEPARTMENT',
  LOCATION = 'LOCATION',
  WORKER_TYPE = 'WORKER_TYPE',
  BUSINESS_UNIT = 'BUSINESS_UNIT',
  DESIGNATION = 'DESIGNATION',
}

export enum EmployeeExitRequestStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  WITHDRAWN = 'WITHDRAWN',
  CANCELLED = 'CANCELLED',
  EXITED = 'EXITED',
}

export enum ExitInitiationReason {
  EMPLOYEE_RESIGNATION = 'EMPLOYEE_RESIGNATION',
  COMPANY_TERMINATION = 'COMPANY_TERMINATION',
}

export enum EmployeeExitTaskStatus {
  PENDING = 'PENDING',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
}

/** Channels a job listing can be published to. */
export enum JobPublicationChannel {
  CAREER_PORTAL = 'CAREER_PORTAL',
  INTERNAL_PORTAL = 'INTERNAL_PORTAL',
  LINKEDIN = 'LINKEDIN',
  NAUKRI = 'NAUKRI',
  INDEED = 'INDEED',
}

/**
 * Publication state per channel. INTEGRATION_NOT_CONFIGURED is what external
 * job boards report while no credentials/client exist for them - the API
 * never claims a successful external post it did not make.
 */
export enum JobPublicationStatus {
  NOT_PUBLISHED = 'NOT_PUBLISHED',
  PUBLISHED = 'PUBLISHED',
  INTEGRATION_NOT_CONFIGURED = 'INTEGRATION_NOT_CONFIGURED',
}

/** Readiness checklist items surfaced on the job detail screen. */
export enum JobChecklistItem {
  CREATE_JOB = 'CREATE_JOB',
  PUBLISH_INTERNALLY = 'PUBLISH_INTERNALLY',
  ADD_HIRING_TEAM = 'ADD_HIRING_TEAM',
  ADD_SCORECARDS = 'ADD_SCORECARDS',
  PUBLISH_EXTERNALLY = 'PUBLISH_EXTERNALLY',
}

// ─── Stage 5: Employee Self Review ──────────────────────────────────────────

/**
 * Lifecycle of one employee's self review. NOT_STARTED is deliberately absent:
 * it is a virtual state reported by the API when no `self_reviews` row exists
 * yet, so it never needs persisting.
 */
export enum SelfReviewStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
}

/** Wizard sections, used as the key space of `self_reviews.section_state`. */
export enum SelfReviewSection {
  GOALS = 'GOALS',
  ACCOMPLISHMENTS = 'ACCOMPLISHMENTS',
  CHALLENGES = 'CHALLENGES',
  LEARNING = 'LEARNING',
  FUTURE_GOALS = 'FUTURE_GOALS',
  OVERALL = 'OVERALL',
}

/** Per-section completion, driving the UI progress indicator. */
export enum ReviewSectionState {
  EMPTY = 'EMPTY',
  PARTIAL = 'PARTIAL',
  COMPLETE = 'COMPLETE',
}

/**
 * Discriminator for `self_review_entries`. The four repeatable sections share
 * title/description/ordering and differ only in one or two extra fields, so
 * they live in one table rather than four near-identical ones.
 */
export enum SelfReviewEntryType {
  ACCOMPLISHMENT = 'ACCOMPLISHMENT',
  CHALLENGE = 'CHALLENGE',
  LEARNING = 'LEARNING',
  FUTURE_GOAL = 'FUTURE_GOAL',
}

/** Kind of learning captured in a LEARNING entry. */
export enum LearningCategory {
  SKILL = 'SKILL',
  TRAINING = 'TRAINING',
  CERTIFICATION = 'CERTIFICATION',
  KNOWLEDGE = 'KNOWLEDGE',
  OTHER = 'OTHER',
}

/**
 * The shared five-point performance scale. These are the same literals the
 * manager review has always produced in `computeRating()`; naming them keeps
 * self and manager ratings on one scale so the two can be compared.
 */
export enum PerformanceRatingCode {
  OUTSTANDING = 'OUTSTANDING',
  EXCEEDS_EXPECTATIONS = 'EXCEEDS_EXPECTATIONS',
  MEETS_EXPECTATIONS = 'MEETS_EXPECTATIONS',
  NEEDS_IMPROVEMENT = 'NEEDS_IMPROVEMENT',
  BELOW_EXPECTATIONS = 'BELOW_EXPECTATIONS',
}

/** Transitions recorded in `self_review_history`. */
export enum SelfReviewHistoryAction {
  STARTED = 'STARTED',
  DRAFT_SAVED = 'DRAFT_SAVED',
  SUBMITTED = 'SUBMITTED',
  REOPENED = 'REOPENED',
}

// ─── Stage 6: Manager Review ────────────────────────────────────────────────

/**
 * Lifecycle of one manager's review of one employee. Mirrors
 * {@link SelfReviewStatus}: NOT_STARTED stays virtual, reported by the API when
 * no `manager_reviews` row exists yet.
 */
export enum ManagerReviewStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
}

/**
 * Sections of the manager review form. Shorter than the self review's — the
 * manager assesses goals and writes an overall verdict; the narrative sections
 * belong to the employee.
 */
export enum ManagerReviewSection {
  GOALS = 'GOALS',
  OVERALL = 'OVERALL',
}

/** Transitions recorded in `manager_review_history`. */
export enum ManagerReviewHistoryAction {
  STARTED = 'STARTED',
  DRAFT_SAVED = 'DRAFT_SAVED',
  SUBMITTED = 'SUBMITTED',
  REOPENED = 'REOPENED',
  /** A draft taken over because the manager who started it has left. */
  REASSIGNED = 'REASSIGNED',
}

/**
 * Why a manager is reviewing a particular employee.
 *
 * DIRECT is the normal case. The other two exist because a departed manager's
 * reports would otherwise be reviewable by nobody: exit completion only moves
 * them once the leaver finishes every exit task and the exit survey, which can
 * never happen. Precedence is EXIT_REPLACEMENT over SKIP_LEVEL — when HR has
 * already nominated who takes over, that choice wins over the org chart.
 */
export enum ReviewerRouting {
  DIRECT = 'DIRECT',
  EXIT_REPLACEMENT = 'EXIT_REPLACEMENT',
  SKIP_LEVEL = 'SKIP_LEVEL',
}

// ─── Stage 7: Peer Review ───────────────────────────────────────────────────

/**
 * Lifecycle of a peer nomination — who reviews whom.
 *
 * Kept separate from the review itself because they are two state machines:
 * a nomination can be declined before any feedback is ever written.
 */
export enum PeerNominationStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  DECLINED = 'DECLINED',
}

/** Who put a peer forward. Decides whether the nomination needs approval. */
export enum PeerNominationSource {
  EMPLOYEE = 'EMPLOYEE',
  MANAGER = 'MANAGER',
  HR = 'HR',
}

/** Lifecycle of one department or business head's review of one employee. */
export enum HeadReviewStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
}

/** Lifecycle of one peer's feedback on one employee. */
export enum PeerReviewStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
}

/** Transitions recorded in `peer_review_history`. */
export enum PeerReviewHistoryAction {
  NOMINATED = 'NOMINATED',
  APPROVED = 'APPROVED',
  DECLINED = 'DECLINED',
  STARTED = 'STARTED',
  DRAFT_SAVED = 'DRAFT_SAVED',
  SUBMITTED = 'SUBMITTED',
  REOPENED = 'REOPENED',
}

// ─── Stage 8: Final Rating Release ──────────────────────────────────────────

/**
 * Lifecycle of one released rating.
 *
 * A row only exists once HR has released it — there is deliberately no PENDING
 * state, because "not yet released" is the absence of a row, and inventing a
 * status for it would mean writing a row per participant before anyone has
 * decided to communicate anything.
 */
export enum FinalRatingStatus {
  RELEASED = 'RELEASED',
  ACKNOWLEDGED = 'ACKNOWLEDGED',
  REVOKED = 'REVOKED',
}

/** Transitions recorded in `performance_final_rating_history`. */
export enum FinalRatingHistoryAction {
  RELEASED = 'RELEASED',
  ACKNOWLEDGED = 'ACKNOWLEDGED',
  REVOKED = 'REVOKED',
  RE_RELEASED = 'RE_RELEASED',
}

/**
 * How a release was triggered. Recorded on the snapshot so an auditor can tell
 * an explicit HR action from the automatic path `show_results_immediately`
 * opens up.
 */
export enum FinalRatingReleaseMode {
  MANUAL = 'MANUAL',
  AUTOMATIC = 'AUTOMATIC',
}

/**
 * Why a participant cannot be released. Returned by the release preview so the
 * UI can anchor each blocked row on a reason rather than silently omitting it.
 */
export enum FinalRatingBlockReason {
  NO_MANAGER_REVIEW = 'NO_MANAGER_REVIEW',
  MANAGER_REVIEW_NOT_SUBMITTED = 'MANAGER_REVIEW_NOT_SUBMITTED',
  NO_FINAL_RATING = 'NO_FINAL_RATING',
  ALREADY_RELEASED = 'ALREADY_RELEASED',
}

// ─── Stage 9: Rating Appeals ────────────────────────────────────────────────

/**
 * Lifecycle of one appeal against a released rating.
 *
 * Two levels, not a free-form ticket: the manager answers first, and HR is the
 * escalation — entered either because the employee rejects the response or
 * because the response clock runs out. RESOLVED and WITHDRAWN are terminal.
 */
export enum AppealStatus {
  RAISED = 'RAISED',
  RESPONDED = 'RESPONDED',
  HR_REVIEW = 'HR_REVIEW',
  RESOLVED = 'RESOLVED',
  WITHDRAWN = 'WITHDRAWN',
}

/** How a resolved appeal ended. Null while the appeal is still open. */
export enum AppealResolution {
  ACCEPTED_RESPONSE = 'ACCEPTED_RESPONSE',
  UPHELD = 'UPHELD',
  DECLINED = 'DECLINED',
  WITHDRAWN = 'WITHDRAWN',
}

/** Why an appeal reached HR. Recorded so a reviewer can tell the two apart. */
export enum AppealEscalationReason {
  EMPLOYEE_REJECTED = 'EMPLOYEE_REJECTED',
  RESPONSE_OVERDUE = 'RESPONSE_OVERDUE',
  NO_MANAGER = 'NO_MANAGER',
}

/** The employee's verdict on the manager's response. */
export enum AppealEmployeeDecision {
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
}

/** HR's decision. UPHELD is the only value that changes a rating. */
export enum AppealHrDecision {
  UPHELD = 'UPHELD',
  DECLINED = 'DECLINED',
}

/** Transitions recorded in `performance_rating_appeal_history`. */
export enum AppealHistoryAction {
  RAISED = 'RAISED',
  RESPONDED = 'RESPONDED',
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
  ESCALATED = 'ESCALATED',
  UPHELD = 'UPHELD',
  DECLINED = 'DECLINED',
  WITHDRAWN = 'WITHDRAWN',
}

// ─── Manager review escalation (board step 7) ───────────────────────────────

/** How an escalated manager review stopped being HR's problem. */
export enum ManagerReviewEscalationResolution {
  SUBMITTED = 'SUBMITTED',
  CYCLE_CLOSED = 'CYCLE_CLOSED',
}

/**
 * How close to its deadline an escalated review is — computed on read, since
 * it changes daily while the escalation itself does not.
 */
export enum ManagerReviewEscalationSeverity {
  AT_RISK = 'AT_RISK',
  OVERDUE = 'OVERDUE',
}

// ─── Per-employee calibration (board step 14) ───

/** Transitions recorded in `performance_calibration_adjustment_history`. */
export enum CalibrationAdjustmentHistoryAction {
  ADJUSTED = 'ADJUSTED',
  /** A stale adjustment re-affirmed against the manager's revised rating. */
  CONFIRMED = 'CONFIRMED',
  /** Moved back to the manager's rating, removing the adjustment. */
  CLEARED = 'CLEARED',
  /** Overridden by an upheld appeal after release. */
  SUPERSEDED = 'SUPERSEDED',
  /** Changed or cleared by HR deciding a manager's dispute in their favour. */
  DISPUTE_RESOLVED = 'DISPUTE_RESOLVED',
}

/** Where an employee's manager review stands, as the calibration grid shows it. */
export enum CalibrationReviewState {
  NOT_STARTED = 'NOT_STARTED',
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
}

// ─── Calibration disputes (board step 15) ───

/** Where a manager's dispute of a calibration move stands. */
export enum CalibrationDisputeStatus {
  /** Waiting on the rating manager's own manager. */
  WITH_SKIP_LEVEL = 'WITH_SKIP_LEVEL',
  /** Waiting on HR — after the skip-level answered, or when there was no one to ask. */
  AWAITING_HR = 'AWAITING_HR',
  RESOLVED = 'RESOLVED',
  /** Taken back by the manager before HR decided. */
  WITHDRAWN = 'WITHDRAWN',
  /** HR changed or cleared the move while the dispute was open. */
  SUPERSEDED = 'SUPERSEDED',
}

/** What the skip-level told HR. */
export enum CalibrationDisputeRecommendation {
  BACK_MANAGER = 'BACK_MANAGER',
  BACK_CALIBRATION = 'BACK_CALIBRATION',
}

/** HR's decision. CHANGED is the only value that moves a rating. */
export enum CalibrationDisputeOutcome {
  UPHELD = 'UPHELD',
  CHANGED = 'CHANGED',
}

// ─── Development assignments (board step 25) ───

export enum DevelopmentAssignmentType {
  TRAINING = 'TRAINING',
  COACHING = 'COACHING',
  CERTIFICATION = 'CERTIFICATION',
}

export enum DevelopmentAssignmentStatus {
  ASSIGNED = 'ASSIGNED',
  IN_PROGRESS = 'IN_PROGRESS',
  /** The employee says it is done; waiting on the manager. */
  COMPLETED = 'COMPLETED',
  CONFIRMED = 'CONFIRMED',
  CANCELLED = 'CANCELLED',
}

/** The manager's answer to a completion. */
export enum DevelopmentConfirmDecision {
  CONFIRM = 'CONFIRM',
  SEND_BACK = 'SEND_BACK',
}

/** Whether someone a cycle flagged has anything assigned to them. */
export enum DevelopmentCoverageState {
  COVERED = 'COVERED',
  NOT_COVERED = 'NOT_COVERED',
}

// ─── Pulse surveys (board step 06) ───

export enum PulseSurveyStatus {
  DRAFT = 'DRAFT',
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}

export enum PulseQuestionType {
  /** 1–5, or 0–10 for an eNPS question. */
  SCALE = 'SCALE',
  SINGLE_CHOICE = 'SINGLE_CHOICE',
  MULTI_CHOICE = 'MULTI_CHOICE',
  TEXT = 'TEXT',
}

/** Who a pulse goes to. */
export enum PulseAudienceType {
  /** A review cycle's participants. */
  CYCLE = 'CYCLE',
  DEPARTMENTS = 'DEPARTMENTS',
  COMPANY = 'COMPANY',
}

// ─── Performance notifications ───

/** What happened to one performance notification. */
export enum PerformanceNotificationStatus {
  /** Handed to the email queue. */
  QUEUED = 'QUEUED',
  /** The queue refused it. */
  FAILED = 'FAILED',
  /** The company switched the trigger off; nobody was told. */
  DISABLED = 'DISABLED',
  /** The person has no email address. */
  NO_EMAIL = 'NO_EMAIL',
  /** There was nobody to tell — no HR, no manager. */
  NO_RECIPIENT = 'NO_RECIPIENT',
}

/** Whose wording a notification used. */
export enum PerformanceNotificationTemplateSource {
  COMPANY = 'COMPANY',
  DEFAULT = 'DEFAULT',
}

// ─── Rating below threshold → PIP (board step 23) ───

/** What HR decided about a low released rating. */
export enum PipCandidateDecision {
  STARTED = 'STARTED',
  DISMISSED = 'DISMISSED',
}

/** Where an employee on the PIP list stands, as HR's list shows it. */
export enum PipCandidateState {
  /** Nothing in the way — HR can start a PIP or dismiss. */
  READY = 'READY',
  /** An appeal against the rating is open; a PIP has to wait for it. */
  WAITING_ON_APPEAL = 'WAITING_ON_APPEAL',
  /** A PIP is already in draft, awaiting approval or active. */
  HAS_ACTIVE_PIP = 'HAS_ACTIVE_PIP',
  STARTED = 'STARTED',
  DISMISSED = 'DISMISSED',
}

// ─── Closure conversation (board step 22) ───

/** Where an employee's closure conversation stands for a cycle. */
export enum ClosureConversationState {
  NOT_BOOKED = 'NOT_BOOKED',
  BOOKED = 'BOOKED',
  /** The 1-on-1 was completed — the cycle is closed for this employee. */
  HELD = 'HELD',
  /** The last one was missed or cancelled; it needs a new slot. */
  NEEDS_NEW_SLOT = 'NEEDS_NEW_SLOT',
  /** The employee has left, so there is no one to have it with. */
  NOT_NEEDED = 'NOT_NEEDED',
}

// ─── Promotion recommendation (board step 27) ───

/** The manager's view, recorded on their review. Null means unanswered. */
export enum PromotionReadiness {
  READY_NOW = 'READY_NOW',
  /** Listed for planning; HR does not decide on it this cycle. */
  READY_NEXT_CYCLE = 'READY_NEXT_CYCLE',
  NOT_READY = 'NOT_READY',
}

export enum PromotionApplicationStatus {
  APPLIED = 'APPLIED',
  SKIPPED = 'SKIPPED',
  FAILED = 'FAILED',
}

export enum PromotionDecisionOutcome {
  APPROVED = 'APPROVED',
  DEFERRED = 'DEFERRED',
  DECLINED = 'DECLINED',
}

/** Where a recommendation stands, as HR's list shows it. */
export enum PromotionRecommendationState {
  AWAITING_DECISION = 'AWAITING_DECISION',
  /** The cycle requires calibration and it is not finalised yet. */
  WAITING_ON_CALIBRATION = 'WAITING_ON_CALIBRATION',
  APPROVED = 'APPROVED',
  DEFERRED = 'DEFERRED',
  DECLINED = 'DECLINED',
  /** A reopened review changed what HR had decided on. */
  RECOMMENDATION_CHANGED = 'RECOMMENDATION_CHANGED',
  /** Ready next cycle — no decision needed now. */
  PIPELINE = 'PIPELINE',
}

/** Why a released rating produced no line in a generated compensation review. */
export enum IncrementSkipReason {
  NO_PAYROLL = 'NO_PAYROLL',
  PAYROLL_DISABLED = 'PAYROLL_DISABLED',
  /** Daily, hourly or piece-rate pay: no CTC to raise by a percentage. */
  UNSUPPORTED_REMUNERATION_TYPE = 'UNSUPPORTED_REMUNERATION_TYPE',
  NO_SALARY = 'NO_SALARY',
}

/** Where one compensation line stands against payroll. */
export enum CompensationPayrollLineState {
  READY = 'READY',
  /** Payroll warned about something; goes only when HR confirms. */
  NEEDS_CONFIRMATION = 'NEEDS_CONFIRMATION',
  BLOCKED = 'BLOCKED',
  /** A 0% raise — nothing to send. */
  NO_CHANGE = 'NO_CHANGE',
  PUSHED = 'PUSHED',
}

export enum CandidateSalaryFrequency {
  DAILY = 'DAILY',
  MONTHLY = 'MONTHLY',
  ANNUALLY = 'ANNUALLY',
}

export enum PraiseTypeEnum {
  TEAM_PLAYER = 'team_player',
  PROBLEM_SOLVER = 'problem_solver',
  GOING_EXTRA_MILE = 'going_extra_mile',
  CUSTOMER_CHAMPION = 'customer_champion',
}

export enum PayGroupFrequency {
  WEEKLY = 'WEEKLY',
  BI_WEEKLY = 'BI_WEEKLY',
  SEMI_MONTHLY = 'SEMI_MONTHLY',
  MONTHLY = 'MONTHLY',
}

export enum OTPaymentBasisType {
  HOURLY_MULTIPLIER = 'hourly_multiplier',
  FIXED_PER_HOUR = 'fixed_per_hour',
  LUMP_SUM = 'lump_sum',
}

export enum OvertimeAttendanceHoursType {
  EFFECTIVE_HOURS = 'effective_hours',
  GROSS_HOURS = 'gross_hours',
}

export enum OvertimeApprovalFlowType {
  INFORM_MANAGER_IN_ADVANCE = 'inform_manager_in_advance',
  AUTO_CALCULATE_AND_REQUEST_APPROVAL = 'auto_calculate_and_request_approval',
  AUTO_CALCULATE_AND_PAY = 'auto_calculate_and_pay',
}

export enum OvertimeConsideredOnType {
  DAILY = 'daily',
  WEEKLY = 'weekly',
  MONTHLY = 'monthly',
}

export enum OvertimeRequestForType {
  OVERTIME_PAY = 'overtime_pay',
  COMP_OFF_CREDIT = 'comp_off_credit',
}

export enum OvertimeRequestStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  CANCELLED = 'cancelled',
}

export enum LeaveReportType {
  REJECTED = 'rejected',
  CARRYOVERS = 'carryovers',
  BALANCE = 'balance',
  REQUESTS = 'requests',
  HOURLY_REQUESTS = 'hourly-requests',
  EXPIRY = 'expiry',
  COMPOFF_REQUESTS = 'compoff-requests',
  ACCRUED = 'accrued',
  CONSUMED = 'consumed',
  OPENING_CLOSING = 'opening-closing',
  BALANCE_YTD = 'balance-ytd',
  NEGATIVE_BALANCE = 'negative-balance',
  TEAM_BALANCES = 'team-balances',
  UNPLANNED_REQUESTS = 'unplanned-requests',
}

export enum AttendanceReportType {
  EXCEPTION_LOGS = 'exception-logs',
  SUMMARY = 'summary',
}

export enum PunctualityReportType {
  AVG_WORK_HOURS = 'avg-work-hours',
}
