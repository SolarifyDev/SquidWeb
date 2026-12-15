import { apiV2, getPage, type PagedResult } from 'utils/request'

export interface PlanRiskReason {
  code: string
  environmentId?: number | null
  environmentName?: string | null
}

export interface PlanFieldChange {
  path: string
  current?: unknown
  requested?: unknown
  isSecret: boolean
}

export interface PlanOperationSummary {
  ref: string
  operationId: string
  summary: string
  /** The server sends `ChangeRisk` as a number (1 Low, 2 Medium, 3 High). */
  risk?: number | string | null
  riskReasons?: PlanRiskReason[] | null
  details?: string[] | null
  diff?: { available: boolean; unavailableReason?: string | null; changes?: PlanFieldChange[] | null } | null
}

/** What a person confirms: built by the server, never by the client. */
export interface PlanConfirmation {
  planId: string
  risk: number | string
  expiresAt: string
  operations: PlanOperationSummary[]
}

export interface PlanApproval {
  planId: string
  spaceId: number
  status: number | string
  expiresAt: string
  createdDate: string
  confirmation: PlanConfirmation
}

export function listPendingPlanApprovals(spaceId: number, take = 50): Promise<PagedResult<PlanApproval>> {
  return getPage<PlanApproval>('/v2/plans/approvals/pending', { skip: 0, take }, { spaceId }, { noCache: true })
}

export function approvePlan(planId: string) {
  return apiV2.post<PlanApproval, { planId: string }>(`/v2/plans/${encodeURIComponent(planId)}/approve`, { planId })
}

export function rejectPlan(planId: string) {
  return apiV2.post<PlanApproval, { planId: string }>(`/v2/plans/${encodeURIComponent(planId)}/reject`, { planId })
}
