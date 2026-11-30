import React from 'react';
import { Popover, Select } from 'antd';
import { FilterOutlined } from '@ant-design/icons';
import type { ProjectDashboardEnvironment } from 'pages/apis/project';
import { activeFilterCount, type ProjectsFilter } from './projectsModel';

interface ProjectFiltersProps {
  filter: ProjectsFilter;
  groups: Array<{ id: number; name: string }>;
  environments: ProjectDashboardEnvironment[];
  onChange: (filter: ProjectsFilter) => void;
}

// Which groups and environment columns to show; remembered per space, like Octopus' saved dashboard view.
export function ProjectFilters({ filter, groups, environments, onChange }: ProjectFiltersProps) {
  const count = activeFilterCount(filter);

  const content = (
    <div className="w-[300px] space-y-3">
      <FilterField label="Project groups" placeholder="All project groups" value={filter.groupIds} options={groups} onChange={(groupIds) => onChange({ ...filter, groupIds })} />
      <FilterField label="Environments" placeholder="All environments" value={filter.environmentIds} options={environments} onChange={(environmentIds) => onChange({ ...filter, environmentIds })} />
      <div className="flex items-center justify-between pt-1 text-[12px] text-slate-400">
        <span>Remembered on this browser</span>
        {count > 0 ? <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={() => onChange({ ...filter, groupIds: [], environmentIds: [] })}>Clear</button> : null}
      </div>
    </div>
  );

  return (
    <Popover content={content} trigger="click" placement="bottomLeft" arrow={false}>
      <button type="button" className={`sq-btn ${count > 0 ? 'sq-btn-secondary' : 'sq-btn-quiet'}`}>
        <FilterOutlined />
        Filters
        {count > 0 ? <span className="sq-projects-count" style={{ background: 'rgba(13,128,216,0.12)', color: '#0a5c9c' }}>{count}</span> : null}
      </button>
    </Popover>
  );
}

function FilterField({ label, placeholder, value, options, onChange }: { label: string; placeholder: string; value: number[]; options: Array<{ id: number; name: string }>; onChange: (value: number[]) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12.5px] font-medium text-slate-600">{label}</span>
      <Select mode="multiple" allowClear className="w-full" placeholder={placeholder} value={value} onChange={onChange} options={options.map((option) => ({ value: option.id, label: option.name }))} optionFilterProp="label" maxTagCount="responsive" />
    </label>
  );
}
