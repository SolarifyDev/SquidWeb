import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ClusterOutlined, FilterOutlined, PlusOutlined } from '@ant-design/icons'
import { EmptyState, ListGroup, ListPage, ListPagination, ListSkeleton, NoMatches, ResourceRow, StatusChip } from 'components/listPage/ListPage'
import { useClientList } from 'components/listPage/useClientList'
import { useSpace } from 'contexts/SpaceContext'
import type { UpgradeInfoResponseData } from 'pages/apis/machine'
import TargetFilterBar from './TargetFilterBar'
import { HealthChip, TargetTypeIcon } from './targetVisuals'
import { useDeploymentTargets, useTentacleUpgradeInfo } from './useDeploymentTargets'
import { EMPTY_FILTERS, groupByHealth, isTentacleAgentStyle, matchesFilters, matchesSearch, scopeSummary, sortForDisplay, typeFilterOptions, type DeploymentTarget, type TargetFilters } from './deploymentTargetsModel'

// Environments reads target health with the same rules as this list.
export { resolveMachineHealthState } from './deploymentTargetsModel'

function rowDescription(target: DeploymentTarget): string {
  return [target.communicationStyle, target.summary].filter(Boolean).join(' · ')
}

function UpgradeBadge({ target, info }: { target: DeploymentTarget; info?: UpgradeInfoResponseData }) {
  if (!isTentacleAgentStyle(target.rawCommunicationStyle) || !info?.canUpgrade) return null

  return <span title={info.reason}><StatusChip tone="info" dot={false}>Upgrade available</StatusChip></span>
}

function TargetRow({ target, spaceSlug, upgradeInfo }: { target: DeploymentTarget; spaceSlug: string; upgradeInfo?: UpgradeInfoResponseData }) {
  return (
    <ResourceRow
      to={`/${spaceSlug}/deployment/targets/${target.id}/settings`}
      icon={<TargetTypeIcon type={target.communicationStyle} disabled={target.healthState === 'Disabled'} />}
      title={target.name}
      badges={<><HealthChip state={target.healthState} /><UpgradeBadge target={target} info={upgradeInfo} /></>}
      description={rowDescription(target)}
      meta={<span className="max-w-[300px] truncate">{scopeSummary(target)}</span>}
    />
  )
}

function AddTargetButton({ spaceSlug }: { spaceSlug: string }) {
  return <Link to={`/${spaceSlug}/deployment/targets/add`} className="sq-btn sq-btn-primary"><PlusOutlined />Add Deployment Target</Link>
}

const DeploymentTargets: React.FC = () => {
  const { space } = useSpace()
  const { loading, targets, environmentNames, tagNames } = useDeploymentTargets(space.id)
  const [filters, setFilters] = useState<TargetFilters>(EMPTY_FILTERS)

  const filtered = useMemo(() => sortForDisplay(targets.filter((target) => matchesFilters(target, filters))), [targets, filters])
  const list = useClientList(filtered, matchesSearch)
  const upgradeInfoById = useTentacleUpgradeInfo(list.visible, space.id)
  const groups = useMemo(() => groupByHealth(list.visible), [list.visible])
  const clearAll = () => {
    list.setQuery('')
    setFilters(EMPTY_FILTERS)
  }

  const renderBody = () => {
    if (loading && targets.length === 0) return <ListSkeleton rows={5} />
    if (targets.length === 0) return <EmptyState icon={<ClusterOutlined />} title="No deployment targets yet" description="Deployment targets are the servers, clusters and services your releases are deployed to — Kubernetes clusters, Tentacles, SSH hosts and OpenClaw gateways." action={<AddTargetButton spaceSlug={space.slug} />} />
    if (list.filtered.length === 0 && list.query.trim()) return <NoMatches query={list.query} onClear={clearAll} />
    if (list.filtered.length === 0) return <EmptyState icon={<FilterOutlined />} title="No targets match these filters" description="Try fewer environments, tags or health states." action={<button type="button" className="sq-btn sq-btn-secondary" onClick={clearAll}>Clear filters</button>} />

    return groups.map((group) => (
      <ListGroup key={group.title} title={group.title} count={group.items.length}>
        {group.items.map((target) => <TargetRow key={target.id} target={target} spaceSlug={space.slug} upgradeInfo={upgradeInfoById[target.id]} />)}
      </ListGroup>
    ))
  }

  return (
    <ListPage
      title="Deployment Targets"
      description="The servers, clusters and services your releases are deployed to, and how healthy each one is."
      actions={<AddTargetButton spaceSlug={space.slug} />}
      toolbar={targets.length > 0 ? <TargetFilterBar query={list.query} onQueryChange={list.setQuery} filters={filters} onFiltersChange={setFilters} environmentNames={environmentNames} tagNames={tagNames} typeNames={typeFilterOptions(targets)} /> : undefined}
      footer={<ListPagination page={list.page} pageSize={list.pageSize} total={list.filtered.length} onChange={list.setPage} />}
    >
      {renderBody()}
    </ListPage>
  )
}

export default DeploymentTargets
