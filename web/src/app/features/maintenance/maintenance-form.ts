import type {
  MaintenanceCategory,
  MaintenanceCreateInput,
  MaintenancePriority,
  MaintenanceRequest,
  MaintenanceStatus,
  MaintenanceStatusInput,
  MaintenanceUpdateInput,
  Role,
} from '../../core/models';

// ---- words ----
export const CATEGORIES: ReadonlyArray<{ value: MaintenanceCategory; label: string }> = [
  { value: 'plumbing', label: 'Plumbing' },
  { value: 'electrical', label: 'Electrical' },
  { value: 'hvac', label: 'Heating and cooling' },
  { value: 'appliance', label: 'Appliance' },
  { value: 'structural', label: 'Structural' },
  { value: 'pest_control', label: 'Pest control' },
  { value: 'cleaning', label: 'Cleaning' },
  { value: 'locks_keys', label: 'Locks and keys' },
  { value: 'other', label: 'Other' },
];

export const PRIORITIES: ReadonlyArray<{ value: MaintenancePriority; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

export const STATUSES: ReadonlyArray<{ value: MaintenanceStatus; label: string }> = [
  { value: 'open', label: 'Open' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
  { value: 'cancelled', label: 'Cancelled' },
];

export const categoryLabel = (c: MaintenanceCategory): string => CATEGORIES.find((x) => x.value === c)?.label ?? c;
export const priorityLabel = (p: MaintenancePriority): string => PRIORITIES.find((x) => x.value === p)?.label ?? p;
export const statusLabel = (s: MaintenanceStatus): string => STATUSES.find((x) => x.value === s)?.label ?? s;

// ---- the list's "Show" choices ----
// "active" and "unassigned" are not statuses: they become the API's open= and unassigned= filters.
export const VIEWS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'active', label: 'Open work' },
  { value: 'unassigned', label: 'Waiting to be assigned' },
  { value: '', label: 'Everything' },
  ...STATUSES.map((s) => ({ value: s.value as string, label: s.label })),
];

export function viewParams(view: string): { status?: string; open?: string; unassigned?: string } {
  if (view === 'active') return { open: 'true' };
  if (view === 'unassigned') return { unassigned: 'true' };
  return view ? { status: view } : {};
}

export const SORTS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'priority', label: 'Most urgent first' },
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
];

// ---- who may do what (the server enforces the same rules; this only decides which buttons to show) ----
const ACTIVE: readonly MaintenanceStatus[] = ['open', 'assigned', 'in_progress', 'on_hold'];
export const isActive = (s: MaintenanceStatus): boolean => ACTIVE.includes(s);

const TRANSITIONS: Record<MaintenanceStatus, MaintenanceStatus[]> = {
  open: ['assigned', 'in_progress', 'cancelled'],
  assigned: ['open', 'in_progress', 'on_hold', 'cancelled'],
  in_progress: ['on_hold', 'resolved', 'cancelled'],
  on_hold: ['in_progress', 'cancelled'],
  resolved: ['closed', 'open'],
  closed: ['open'],
  cancelled: ['open'],
};

const MAINTENANCE_MOVES: Partial<Record<MaintenanceStatus, MaintenanceStatus[]>> = {
  assigned: ['in_progress', 'on_hold'],
  in_progress: ['on_hold', 'resolved'],
  on_hold: ['in_progress'],
};

// The moves a person can make from the "Change status" box. Moving to "assigned" is not in the list:
// that is done with "Assign", which says who the work goes to.
export function nextStatuses(role: Role | null | undefined, from: MaintenanceStatus): MaintenanceStatus[] {
  let moves: MaintenanceStatus[] = [];
  if (role === 'admin' || role === 'manager') moves = TRANSITIONS[from] ?? [];
  else if (role === 'maintenance') moves = MAINTENANCE_MOVES[from] ?? [];
  return moves.filter((s) => s !== 'assigned');
}

// What a move is called on a button or in a list.
export function moveLabel(from: MaintenanceStatus, to: MaintenanceStatus): string {
  switch (to) {
    case 'in_progress':
      return from === 'on_hold' ? 'Resume work' : 'Start work';
    case 'on_hold':
      return 'Put on hold';
    case 'resolved':
      return 'Mark as resolved';
    case 'closed':
      return 'Close request';
    case 'cancelled':
      return 'Cancel request';
    case 'open':
      return from === 'assigned' ? 'Take off the assignee' : 'Reopen';
    default:
      return statusLabel(to);
  }
}

const isManager = (role: Role | null | undefined): boolean => role === 'admin' || role === 'manager';

export const canCreate = (role: Role | null | undefined): boolean => isManager(role);
export const canAssign = (role: Role | null | undefined, status: MaintenanceStatus): boolean =>
  isManager(role) && isActive(status);
export const canChangeStatus = (role: Role | null | undefined, status: MaintenanceStatus): boolean =>
  nextStatuses(role, status).length > 0;
export const canEdit = (role: Role | null | undefined, status: MaintenanceStatus): boolean =>
  (isManager(role) || role === 'maintenance') && status !== 'closed' && status !== 'cancelled';
export const canComment = (role: Role | null | undefined): boolean => isManager(role) || role === 'maintenance';

// Billing the repair to the tenant: once the work is done, for a unit that has a tenant, and only once.
export const canCharge = (
  role: Role | null | undefined,
  r: Pick<MaintenanceRequest, 'status' | 'unit' | 'tenant' | 'chargedInvoice'>,
): boolean =>
  isManager(role) && !r.chargedInvoice && !!r.unit && !!r.tenant && (r.status === 'resolved' || r.status === 'closed');

// Maintenance staff may only change the schedule, the real cost and the resolution notes.
export const isFullEditor = (role: Role | null | undefined): boolean => isManager(role);

// ---- money ----
const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
export const hasAtMostTwoDecimals = (n: number): boolean => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

// ---- "New request" form ----
export interface CreateFormValue {
  property: string;
  unit: string; // '' = common area
  title: string;
  description: string;
  category: MaintenanceCategory;
  priority: MaintenancePriority;
  permissionToEnter: boolean;
  accessNotes: string;
}

export function createPayload(v: CreateFormValue): MaintenanceCreateInput {
  const payload: MaintenanceCreateInput = {
    title: v.title.trim(),
    description: v.description.trim(),
    category: v.category,
    priority: v.priority,
    permissionToEnter: v.permissionToEnter,
  };
  // For a unit the server finds the property and the tenant itself; for a common area it needs the property.
  if (v.unit) payload.unit = v.unit;
  else payload.property = v.property;
  if (v.accessNotes.trim()) payload.accessNotes = v.accessNotes.trim();
  return payload;
}

// ---- "Edit" form ----
export interface EditFormValue {
  title: string;
  description: string;
  category: MaintenanceCategory;
  priority: MaintenancePriority;
  permissionToEnter: boolean;
  accessNotes: string;
  scheduledFor: string; // YYYY-MM-DD or ''
  estimatedCost: number | null;
  actualCost: number | null;
  resolutionNotes: string;
}

export function editFormFrom(r: MaintenanceRequest): EditFormValue {
  return {
    title: r.title,
    description: r.description,
    category: r.category,
    priority: r.priority,
    permissionToEnter: r.permissionToEnter,
    accessNotes: r.accessNotes ?? '',
    scheduledFor: r.scheduledFor ? r.scheduledFor.slice(0, 10) : '',
    estimatedCost: r.estimatedCost ?? null,
    actualCost: r.actualCost ?? null,
    resolutionNotes: r.resolutionNotes ?? '',
  };
}

// Only what changed is sent, and maintenance staff only ever send the fields they may edit.
export function updatePayload(role: Role | null | undefined, before: MaintenanceRequest, now: EditFormValue): MaintenanceUpdateInput {
  const was = editFormFrom(before);
  const out: MaintenanceUpdateInput = {};
  const trimmed = (s: string): string => s.trim();

  if (isFullEditor(role)) {
    if (trimmed(now.title) !== was.title) out.title = trimmed(now.title);
    if (trimmed(now.description) !== was.description) out.description = trimmed(now.description);
    if (now.category !== was.category) out.category = now.category;
    if (now.priority !== was.priority) out.priority = now.priority;
    if (now.permissionToEnter !== was.permissionToEnter) out.permissionToEnter = now.permissionToEnter;
    if (trimmed(now.accessNotes) !== was.accessNotes) out.accessNotes = trimmed(now.accessNotes);
    if (now.estimatedCost !== null && now.estimatedCost !== was.estimatedCost) out.estimatedCost = round2(now.estimatedCost);
  }
  if (now.scheduledFor && now.scheduledFor !== was.scheduledFor) out.scheduledFor = now.scheduledFor;
  if (now.actualCost !== null && now.actualCost !== was.actualCost) out.actualCost = round2(now.actualCost);
  if (trimmed(now.resolutionNotes) !== was.resolutionNotes) out.resolutionNotes = trimmed(now.resolutionNotes);
  return out;
}

// ---- "Change status" form ----
export interface StatusFormValue {
  status: MaintenanceStatus;
  note: string;
  actualCost: number | null;
  resolutionNotes: string;
}

// The cost and the resolution notes only travel with "resolved"; a blank cost is left alone.
export function statusPayload(v: StatusFormValue): MaintenanceStatusInput {
  const out: MaintenanceStatusInput = { status: v.status };
  if (v.note.trim()) out.note = v.note.trim();
  if (v.status === 'resolved') {
    if (v.actualCost !== null) out.actualCost = round2(v.actualCost);
    if (v.resolutionNotes.trim()) out.resolutionNotes = v.resolutionNotes.trim();
  }
  return out;
}

// ---- links such as /maintenance?priority=urgent&open=true or /maintenance?unassigned=true ----
export interface ListQuery {
  view: string | null; // null = the link did not say
  priority: string;
  property: string;
}

export function parseListQuery(get: (key: string) => string | null): ListQuery {
  const view = get('view');
  const priority = get('priority') ?? '';
  const property = get('property') ?? '';
  let chosen: string | null = null;
  if (view !== null && VIEWS.some((v) => v.value === view)) chosen = view;
  else if (get('unassigned') === 'true') chosen = 'unassigned';
  else if (get('open') === 'true') chosen = 'active';
  return {
    view: chosen,
    priority: PRIORITIES.some((p) => p.value === priority) ? priority : '',
    property: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(property) ? property : '',
  };
}
