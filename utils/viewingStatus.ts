export type ViewingAppointmentStatus =
  | 'pending'
  | 'confirmed'
  | 'reschedule_requested'
  | 'declined'
  | 'cancelled'
  | 'completed'
  | 'no_show'

export type ViewingBadgeTone = 'yellow' | 'orange' | 'green' | 'gray'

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
  declined: 4,
  no_show: 5,
  cancelled: 6
}

const STATUS_BADGE_TONES: Record<ViewingAppointmentStatus, ViewingBadgeTone> = {
  pending: 'yellow',
  reschedule_requested: 'orange',
  confirmed: 'green',
  completed: 'gray',
  declined: 'gray',
  no_show: 'gray',
  cancelled: 'gray'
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

export function viewingBadgeTone(status?: string | null): ViewingBadgeTone {
  return STATUS_BADGE_TONES[normalizeViewingStatus(status)]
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

export function parseManilaViewingTimestamp(scheduledAt?: string | null): number {
  if (!scheduledAt) return Number.NaN
  const trimmed = scheduledAt.trim()
  if (!trimmed) return Number.NaN

  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)
  const normalized = hasTimezone
    ? trimmed
    : `${trimmed.replace(' ', 'T')}+08:00`

  return Date.parse(normalized)
}

export function hasViewingTimePassedManila(scheduledAt?: string | null, nowMs = Date.now()): boolean {
  const scheduledMs = parseManilaViewingTimestamp(scheduledAt)
  if (!Number.isFinite(scheduledMs)) return false
  return scheduledMs <= nowMs
}

export function todayManilaDate(nowMs = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(nowMs))
}

export function compareViewingSchedule(
  a: { status: ViewingAppointmentStatus; scheduled_at?: string; id: number },
  b: { status: ViewingAppointmentStatus; scheduled_at?: string; id: number }
): number {
  const rankDiff = viewingSortRank(a.status) - viewingSortRank(b.status)
  if (rankDiff !== 0) return rankDiff

  const timeA = parseManilaViewingTimestamp(a.scheduled_at)
  const timeB = parseManilaViewingTimestamp(b.scheduled_at)
  const validA = Number.isFinite(timeA)
  const validB = Number.isFinite(timeB)

  if (validA && validB && timeA !== timeB) return timeA - timeB
  if (validA !== validB) return validA ? -1 : 1
  return a.id - b.id
}
