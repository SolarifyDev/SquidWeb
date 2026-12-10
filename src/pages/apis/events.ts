import { apiV2, type PagedResult } from 'utils/request'

/**
 * Audit-event category. Values mirror the server-side smallint enum
 * (Squid.Message.Enums.Events.EventCategory) and MUST NOT be renumbered.
 */
export enum EventCategory {
  DocumentCreated = 1,
  DocumentModified = 2,
  DocumentDeleted = 3,
  DeploymentQueued = 10,
  DeploymentStarted = 11,
  ManualInterventionRaised = 12,
  ManualInterventionSubmitted = 13,
  GuidedFailureRaised = 14,
  DeploymentResumed = 15,
  DeploymentSucceeded = 16,
  DeploymentFailed = 17,
  DeploymentCanceled = 18,
  DeploymentTimedOut = 19,
  ImportedOctopusEvent = 100,
}

/** One persisted audit event from GET /api/v2/events. Mirrors the server EventDto. */
export interface EventDto {
  id: number
  category: number
  categoryName: string
  /** Sentence with {Token} placeholders resolved from referencesJson by the client. */
  messageTemplate: string
  /** jsonb-serialized structured reference args (e.g. {"release":"6.6.2","environment":"PRD"}). */
  referencesJson: string
  spaceId: number
  projectId: number | null
  releaseId: number | null
  deploymentId: number | null
  environmentId: number | null
  machineId: number | null
  serverTaskId: number | null
  /** The audited document's id on document Created/Modified/Deleted events; null on events recorded before it was stored. */
  documentId?: number | null
  userId: number | null
  username: string
  establishedWith: number
  establishedWithName: string
  userAgent: string | null
  occurred: string
}

export type AuditDocumentType = 'DeploymentAccount' | 'Certificate' | 'Machine'

export interface EventsPageDto {
  events: EventDto[]
  /** Pass as `beforeId` to fetch the next (older) page; null when there are no more. */
  nextCursor: number | null
  hasMore: boolean
}

export interface GetEventsParams {
  projectId?: number
  releaseId?: number
  deploymentId?: number
  environmentId?: number
  machineId?: number
  /** Only document events of this type: "DeploymentAccount", "Certificate", "Machine", … */
  documentType?: AuditDocumentType
  /** Only document events of the document with this id (events recorded before ids were stored do not match). */
  documentId?: number
  /** Keyset cursor — return events older than this id. Omit for the newest page. */
  beforeId?: number
  take?: number
}

/**
 * Reads the persisted audit-event feed, keyset-paginated newest-first. SpaceId is
 * resolved server-side from the X-Space-Id header (injected by the request layer),
 * so only the document filters are passed here.
 */
export async function getEvents(params: GetEventsParams): Promise<EventsPageDto> {
  const { take = DEFAULT_EVENTS_TAKE, ...filters } = params
  const page = await apiV2.get<PagedResult<EventDto>>('/v2/events', { params: { ...filters, skip: 0, take } })

  return toEventsPage(page)
}

const DEFAULT_EVENTS_TAKE = 30

/** The canonical page (newest first, filtered by `beforeId`) as the legacy keyset page: more remain when the filter matches more rows than came back. */
function toEventsPage(page: PagedResult<EventDto>): EventsPageDto {
  const hasMore = page.totalCount > page.items.length

  return { events: page.items, nextCursor: hasMore ? page.items[page.items.length - 1]?.id ?? null : null, hasMore }
}
