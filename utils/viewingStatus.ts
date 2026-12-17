export type ViewingAppointmentStatus =
  | 'pending'
  | 'confirmed'
  | 'reschedule_requested'
  | 'declined'
  | 'cancelled'
  | 'completed'
  | 'no_show'

const BACKEND_STATUS_MAP: Record<string, ViewingAppointmentStatus> = {
  REQUESTED: 'pending',
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  RESCHEDULE_REQUESTED: 'reschedule_requested',
  DECLINED: 'declined',
  CANCELLED: 'cancelled',
  COMPLETED: 'completed',
  NO_SHOW: 'no_show'
}

const STATUS_LABELS: Record<ViewingAppointmentStatus, string> = {
  pending: 'Pending',
  reschedule_requested: 'Reschedule requested',
  confirmed: 'Confirmed',
  declined: 'Declined',
  cancelled: 'Cancelled',
  completed: 'Completed',
  no_show: 'No show'
}

const STATUS_SORT_RANK: Record<ViewingAppointmentStatus, number> = {
  pending: 0,
  reschedule_requested: 1,
  confirmed: 2,
  completed: 3,
  no_show: 4,
  declined: 5,
  cancelled: 6
}

const ALLOWED_TRANSITIONS: Record<ViewingAppointmentStatus, ViewingAppointmentStatus[]> = {
  pending: ['confirmed', 'reschedule_requested', 'cancelled'],
  reschedule_requested: ['cancelled'],
  confirmed: ['completed', 'no_show', 'cancelled'],
  declined: [],
  cancelled: [],
  completed: [],
  no_show: []
}

export function normalizeBackendViewingStatus(status?: string | null): string {
  return (status || '').trim().toUpperCase()
}

export function normalizeViewingStatus(status?: string | null): ViewingAppointmentStatus {
  const normalized = normalizeBackendViewingStatus(status)
  return BACKEND_STATUS_MAP[normalized] || 'pending'
}

export function viewingStatusLabel(status?: string | null): string {
  return STATUS_LABELS[normalizeViewingStatus(status)]
}

export function allowedViewingTransitions(status: ViewingAppointmentStatus): ViewingAppointmentStatus[] {
  return ALLOWED_TRANSITIONS[status]
}

export function isViewingTerminalStatus(status: ViewingAppointmentStatus): boolean {
  return ALLOWED_TRANSITIONS[status].length === 0
}

export function viewingSortRank(status: ViewingAppointmentStatus): number {
  return STATUS_SORT_RANK[status]
}

export function compareViewingSchedule(
  a: { status: ViewingAppointmentStatus; scheduled_at?: string; id: number },
  b: { status: ViewingAppointmentStatus; scheduled_at?: string; id: number }
): number {
  const rankDiff = viewingSortRank(a.status) - viewingSortRank(b.status)
  if (rankDiff !== 0) return rankDiff

  const timeA = a.scheduled_at ? Date.parse(a.scheduled_at) : Number.NaN
  const timeB = b.scheduled_at ? Date.parse(b.scheduled_at) : Number.NaN
  const validA = Number.isFinite(timeA)
  const validB = Number.isFinite(timeB)

  if (validA && validB && timeA !== timeB) return timeA - timeB
  if (validA !== validB) return validA ? -1 : 1
  return a.id - b.id
}
