import React from 'react'
import { Select } from 'antd'
import { ListSearch } from 'components/listPage/ListPage'
import { EMPTY_FILTERS, HEALTH_FILTER_OPTIONS, activeFilterCount, type TargetFilters } from './deploymentTargetsModel'

interface TargetFilterBarProps {
  query: string
  onQueryChange: (query: string) => void
  filters: TargetFilters
  onFiltersChange: (filters: TargetFilters) => void
  environmentNames: string[]
  tagNames: string[]
  typeNames: string[]
}

const toOptions = (values: readonly string[]) => values.map((value) => ({ value, label: value }))

function FilterSelect({ label, values, options, onChange }: { label: string; values: string[]; options: string[]; onChange: (values: string[]) => void }) {
  return (
    <Select
      mode="multiple"
      allowClear
      aria-label={label}
      placeholder={label}
      value={values}
      onChange={onChange}
      options={toOptions(options)}
      maxTagCount="responsive"
      optionFilterProp="label"
      style={{ minWidth: 150, maxWidth: 220 }}
    />
  )
}

// The filter box and the four advanced filters on one row (Octopus keeps them in the list card's toolbar).
export default function TargetFilterBar({ query, onQueryChange, filters, onFiltersChange, environmentNames, tagNames, typeNames }: TargetFilterBarProps) {
  const set = (key: keyof TargetFilters) => (values: string[]) => onFiltersChange({ ...filters, [key]: values })
  const active = activeFilterCount(filters)

  return (
    <>
      <ListSearch value={query} onChange={onQueryChange} placeholder="Filter by name, type or address…" />
      <FilterSelect label="Environment" values={filters.environments} options={environmentNames} onChange={set('environments')} />
      <FilterSelect label="Target tag" values={filters.tags} options={tagNames} onChange={set('tags')} />
      <FilterSelect label="Health" values={filters.health} options={HEALTH_FILTER_OPTIONS} onChange={set('health')} />
      <FilterSelect label="Type" values={filters.types} options={typeNames} onChange={set('types')} />
      {active > 0 ? <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={() => onFiltersChange(EMPTY_FILTERS)}>Clear filters</button> : null}
    </>
  )
}
