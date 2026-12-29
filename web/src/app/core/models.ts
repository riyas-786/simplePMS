import type { RentPeriod } from './rent';

export type Role = 'admin' | 'manager' | 'accountant' | 'tenant' | 'maintenance';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  phone?: string;
  isActive: boolean;
  createdAt?: string;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
}

export interface DashboardData {
  generatedAt: string;
  currency: string;
  portfolio: {
    properties: number;
    tenants: number;
    units: { total: number; occupied: number; vacant: number; maintenance: number };
    occupancyRate: number;
  };
  rent: { monthlyRentRoll: number; potentialMonthlyRent: number; vacantMonthlyRent: number };
  receivables: { outstanding: number; outstandingInvoices: number; overdue: number; overdueInvoices: number };
  collections: {
    thisMonth: number;
    lastMonth: number;
    rentDueThisMonth: { billed: number; collected: number; rate: number | null };
  };
  leases: { active: number; expiringIn30Days: number; expiringIn60Days: number; expiringIn90Days: number };
  maintenance: { open: number; urgent: number; unassigned: number; inProgress: number };
}

export interface IncomeMonthRow {
  month: string; // "2026-03"
  collected: number;
  payments: number;
  billed: number;
  billedCollected: number;
  collectionRate: number | null;
}

export interface IncomeReport {
  from: string;
  to: string;
  groupBy: 'month';
  rows: IncomeMonthRow[];
}

export type PropertyType = 'residential' | 'commercial' | 'mixed';

export interface Address {
  line1: string;
  line2?: string;
  city: string;
  state?: string;
  country: string;
  postalCode?: string;
}

export interface UnitStats {
  total: number;
  vacant: number;
  occupied: number;
  maintenance: number;
}

export interface PersonRef {
  id: string;
  name: string;
  email?: string;
}

export interface Property {
  id: string;
  name: string;
  type: PropertyType;
  address: Address;
  description?: string;
  amenities: string[];
  photos: string[];
  manager?: PersonRef | null;
  isActive: boolean;
  unitStats?: UnitStats;
  createdAt: string;
  updatedAt: string;
}

// What the API accepts when creating or editing a property.
export interface PropertyInput {
  name: string;
  type: PropertyType;
  address: Address;
  description?: string;
  amenities: string[];
  manager?: string | null; // null removes the manager
  isActive?: boolean;
}

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export type UnitStatus = 'vacant' | 'occupied' | 'maintenance';

// The property as the unit list shows it (name and city only).
export interface PropertyRef {
  id: string;
  name: string;
  address?: { city?: string };
}

export interface Unit {
  id: string;
  property: PropertyRef;
  unitNumber: string;
  floor?: number;
  bedrooms: number;
  bathrooms: number;
  areaSqft?: number;
  rentAmount: number; // per rentPeriod
  rentPeriod?: RentPeriod; // missing = per month
  depositAmount: number;
  status: UnitStatus;
  amenities: string[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

// What the API accepts when creating or editing a unit.
export interface UnitInput {
  property?: string; // only when creating: a unit never moves to another property
  unitNumber: string;
  floor?: number;
  bedrooms: number;
  bathrooms: number;
  areaSqft?: number;
  rentAmount: number;
  rentPeriod?: RentPeriod;
  depositAmount: number;
  status?: UnitStatus; // never 'occupied': leases set that
  amenities: string[];
  notes?: string;
}

export interface PublicSettings {
  companyName: string;
  currency: string;
}

export type IdType = 'national_id' | 'passport' | 'other';

export interface EmergencyContact {
  name?: string;
  phone?: string;
  relation?: string;
}

// A tenant's current lease, as the tenant list shows it.
export interface TenantLeaseSummary {
  id: string;
  unit: { unitNumber: string; property?: { name: string } };
  endDate: string;
  rentAmount: number;
}

export interface Tenant {
  id: string;
  name: string;
  email?: string;
  phone: string;
  idType?: IdType;
  idNumber?: string;
  nationality?: string;
  dateOfBirth?: string; // ISO date, midnight UTC
  emergencyContact?: EmergencyContact;
  notes?: string;
  user?: string | null; // the portal login's user id
  hasPortalLogin?: boolean;
  isActive: boolean;
  activeLease?: TenantLeaseSummary | null;
  outstanding?: number; // unpaid on all invoices (list only)
  overdue?: number; // the part of it past its due date (list only)
  createdAt: string;
  updatedAt: string;
}

// What the API accepts when creating or editing a tenant. null clears an optional detail.
export interface TenantInput {
  name: string;
  phone: string;
  email?: string | null;
  idType?: IdType | null;
  idNumber?: string;
  nationality?: string;
  dateOfBirth?: string | null; // YYYY-MM-DD
  emergencyContact?: EmergencyContact;
  notes?: string;
  isActive?: boolean;
  user?: string | null;
}

export interface PortalUserInput {
  name: string;
  email: string;
  phone?: string;
  role: 'tenant';
  password: string;
}

export type LeaseStatus = 'draft' | 'active' | 'expired' | 'terminated';
export type PaymentFrequency = 'monthly' | 'quarterly' | 'semiannual' | 'annual';

export interface LeaseRenewal {
  previousEndDate: string;
  newEndDate: string;
  previousRentAmount: number;
  newRentAmount: number;
  effectiveFrom: string;
  renewedAt: string;
}

export interface Lease {
  id: string;
  unit: { id: string; unitNumber: string; status?: UnitStatus; property?: { id: string; name: string } };
  tenant: { id: string; name: string; email?: string; phone?: string };
  startDate: string; // midnight UTC
  endDate: string;
  rentAmount: number; // per rentPeriod
  rentPeriod?: RentPeriod; // missing = per month
  depositAmount: number;
  paymentFrequency: PaymentFrequency;
  dueDay: number;
  status: LeaseStatus;
  activatedAt?: string;
  terminatedAt?: string;
  terminationReason?: string;
  renewals: LeaseRenewal[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

// What the API accepts when creating or editing a lease (what can be edited depends on the lease's status).
export interface LeaseInput {
  unit?: string;
  tenant?: string;
  startDate?: string; // YYYY-MM-DD
  endDate?: string;
  rentAmount?: number;
  rentPeriod?: RentPeriod;
  depositAmount?: number;
  paymentFrequency?: PaymentFrequency;
  dueDay?: number;
  notes?: string;
}

export interface RenewInput {
  newEndDate: string;
  newRentAmount?: number;
}

export interface TerminateInput {
  terminationDate?: string;
  reason?: string;
}

export type InvoiceType = 'rent' | 'deposit' | 'adhoc';
export type InvoiceStatus = 'open' | 'partially_paid' | 'paid' | 'void';
export type LineItemType = 'rent' | 'deposit' | 'late_fee' | 'utility' | 'maintenance' | 'discount' | 'other';
export type PaymentMethod = 'cash' | 'bank_transfer' | 'cheque' | 'card' | 'online' | 'other';

// One charge on an invoice. A discount is stored as a negative amount; everything else is positive.
export interface LineItem {
  description: string;
  type: LineItemType;
  amount: number;
}

export interface PaymentRecord {
  id: string;
  receiptNumber: string;
  amount: number;
  method: PaymentMethod;
  paidAt: string;
  reference?: string;
  notes?: string;
  status: 'completed' | 'reversed';
  reversedAt?: string;
  reversalReason?: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  lease: string;
  unit: { id: string; unitNumber: string; property?: { name: string } };
  tenant: { id: string; name: string; phone?: string };
  type: InvoiceType;
  periodStart?: string;
  periodEnd?: string;
  issueDate: string;
  dueDate: string;
  lineItems: LineItem[];
  total: number;
  amountPaid: number;
  balance: number;
  status: InvoiceStatus;
  isOverdue: boolean;
  lateFeeAppliedAt?: string;
  voidedAt?: string;
  voidReason?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

// One invoice with its payments (what the API returns when a single invoice is opened).
export interface InvoiceDetail extends Invoice {
  payments: PaymentRecord[];
}

// What the API accepts for a new charge (an invoice that is not rent) and when editing an invoice.
export interface InvoiceInput {
  lease?: string;
  dueDate?: string; // YYYY-MM-DD
  periodStart?: string;
  periodEnd?: string;
  notes?: string;
  lineItems?: LineItem[];
}

export interface GenerateResult {
  leases: number;
  created: number;
}

// A payment as the payments list and the receipt show it.
export interface Payment {
  id: string;
  receiptNumber: string;
  invoice: { id: string; invoiceNumber: string; total: number; amountPaid: number; balance: number; status: InvoiceStatus };
  tenant: { id: string; name: string };
  lease?: string;
  amount: number;
  method: PaymentMethod;
  paidAt: string;
  reference?: string;
  notes?: string;
  status: 'completed' | 'reversed';
  reversedAt?: string;
  reversalReason?: string;
  recordedBy?: { id: string; name: string };
  createdAt: string;
}

export interface PaymentInput {
  invoice: string;
  amount: number;
  method: PaymentMethod;
  paidAt?: string; // YYYY-MM-DD; left out means "now"
  reference?: string;
  notes?: string;
}

// What the API answers after recording or reversing a payment.
export interface PaymentResult {
  payment: { id: string; receiptNumber: string; amount: number };
  invoice: { id: string; invoiceNumber: string; status: InvoiceStatus; balance: number };
}

export type MaintenanceStatus = 'open' | 'assigned' | 'in_progress' | 'on_hold' | 'resolved' | 'closed' | 'cancelled';
export type MaintenancePriority = 'low' | 'medium' | 'high' | 'urgent';
export type MaintenanceCategory =
  | 'plumbing'
  | 'electrical'
  | 'hvac'
  | 'appliance'
  | 'structural'
  | 'pest_control'
  | 'cleaning'
  | 'locks_keys'
  | 'other';

export interface MaintenanceComment {
  author?: { id?: string; name: string } | null;
  authorRole?: Role;
  message: string;
  internal: boolean;
  createdAt: string;
}

export interface MaintenanceHistoryEntry {
  status: MaintenanceStatus;
  changedAt: string;
  note?: string;
}

// A repair or maintenance request, as the list and the details show it (the list leaves out comments and history).
export interface MaintenanceRequest {
  id: string;
  requestNumber: string;
  property: { id: string; name: string };
  unit?: { id: string; unitNumber: string } | null; // empty = a common area
  tenant?: { id: string; name: string; phone?: string } | null;
  title: string;
  description: string;
  category: MaintenanceCategory;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  source: 'tenant' | 'staff';
  assignedTo?: { id: string; name: string; phone?: string } | null;
  assignedAt?: string;
  scheduledFor?: string;
  permissionToEnter: boolean;
  accessNotes?: string;
  estimatedCost?: number;
  actualCost?: number;
  resolutionNotes?: string;
  resolvedAt?: string;
  closedAt?: string;
  chargedInvoice?: { id: string; invoiceNumber: string; status: InvoiceStatus; balance: number } | null;
  chargedAmount?: number;
  comments?: MaintenanceComment[];
  statusHistory?: MaintenanceHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface MaintenanceCreateInput {
  property?: string;
  unit?: string;
  title: string;
  description: string;
  category: MaintenanceCategory;
  priority: MaintenancePriority;
  permissionToEnter: boolean;
  accessNotes?: string;
}

// What the API accepts when editing a request (maintenance staff may only send the last four).
export interface MaintenanceUpdateInput {
  title?: string;
  description?: string;
  category?: MaintenanceCategory;
  priority?: MaintenancePriority;
  permissionToEnter?: boolean;
  accessNotes?: string;
  scheduledFor?: string; // YYYY-MM-DD
  estimatedCost?: number;
  actualCost?: number;
  resolutionNotes?: string;
}

export interface MaintenanceStatusInput {
  status: MaintenanceStatus;
  note?: string;
  actualCost?: number;
  resolutionNotes?: string;
}

export interface MaintenanceAssignInput {
  assignedTo: string;
  scheduledFor?: string;
  note?: string;
}

export interface MaintenanceChargeInput {
  amount?: number;
  description?: string;
  dueDate?: string;
}

export interface Assignee {
  id: string;
  name: string;
  email: string;
  phone?: string;
}

// What the API accepts when creating a login for a member of staff.
export interface UserCreateInput {
  name: string;
  email: string;
  phone?: string;
  role: Role;
  password: string;
}

export interface UserUpdateInput {
  name?: string;
  phone?: string;
  role?: Role;
  isActive?: boolean;
  password?: string;
}

export interface LateFeeSettings {
  enabled: boolean;
  mode: 'flat' | 'percent';
  value: number;
  graceDays: number;
}

// Email reminders to tenants about rent that is coming due or late.
export interface ReminderSettings {
  enabled: boolean;
  daysBefore: number;
  overdueEnabled: boolean;
  overdueEveryDays: number;
  paymentNote: string;
  countryCode: string; // digits, for WhatsApp numbers written without one
}

// Company-wide settings, as the settings screen reads them.
export interface AppSettings {
  companyName: string;
  currency: string;
  billing: { invoiceLeadDays: number; lateFee: LateFeeSettings };
  reminders: ReminderSettings;
  updatedAt?: string;
}

// What the API accepts when saving settings: only the parts that changed.
export interface SettingsPatch {
  companyName?: string;
  currency?: string;
  billing?: {
    invoiceLeadDays?: number;
    lateFee?: Partial<LateFeeSettings>;
  };
  reminders?: Partial<ReminderSettings>;
}

export interface MailStatus {
  configured: boolean;
  from: string | null;
  host: string | null;
  enabled: boolean;
}

export interface ReminderRun {
  sent: number;
  skippedNoEmail: number;
  failed: number;
  errors: string[];
  off?: boolean;
}

export type AttachmentOwner = 'maintenance' | 'lease' | 'tenant';

// A photo or document attached to a repair request, a lease or a tenant.
export interface Attachment {
  id: string;
  ownerType: AttachmentOwner;
  owner: string;
  originalName: string;
  mimeType: string;
  size: number;
  uploadedBy?: { id?: string; name: string } | string | null;
  uploadedByRole?: Role;
  createdAt: string;
  canDelete: boolean; // decided by the server for the signed-in person
}

export interface AttachmentList {
  data: Attachment[];
  canUpload: boolean;
  maxPerOwner: number;
}

// A saved copy of all the data and uploaded files (administrators only).
export interface BackupInfo {
  name: string;
  kind: 'manual' | 'auto';
  createdAt: string;
  records: number;
  uploadFiles: number;
  size: number;
}

export interface BackupList {
  data: BackupInfo[];
  folder: string;
  keepAutomatic: number;
}

// Bringing existing records in from a spreadsheet (saved as CSV).
export type ImportKind = 'properties' | 'units' | 'tenants' | 'leases';

export interface ImportTemplate {
  kind: ImportKind;
  columns: { name: string; required: boolean; help: string; example: string }[];
  csv: string;
}

export interface ImportProblem {
  row: number;
  message: string;
}

export interface ImportReport {
  kind: ImportKind;
  total: number;
  willCreate: number;
  skipped: ImportProblem[];
  errors: ImportProblem[];
  ignoredColumns: string[];
  notes: string[];
  preview: Record<string, string | number>[];
}

export interface ImportResult {
  kind: ImportKind;
  created: number;
  skipped: number;
}

export interface DataIssue {
  level: 'error' | 'warning' | 'info';
  title: string;
  count: number;
  hint: string;
}

export interface DataHealth {
  counts: { units: number; tenants: number; activeLeases: number };
  issues: DataIssue[];
  ok: boolean;
}
