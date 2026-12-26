import { Select } from 'antd'
import type { RoleLimits } from 'pages/apis/team'

interface NamedItem {
  id: number
  name: string
}

/** The project groups, projects and environments a role is limited to. */
export function RoleLimitsFields({ value, onChange, projectGroups, projects, environments, loading }: {
  value: RoleLimits
  onChange: (value: RoleLimits) => void
  projectGroups: NamedItem[]
  projects: NamedItem[]
  environments: NamedItem[]
  loading: boolean
}) {
  const fields: { key: keyof RoleLimits; label: string; items: NamedItem[] }[] = [
    { key: 'projectGroupIds', label: 'Select project groups', items: projectGroups },
    { key: 'projectIds', label: 'Select projects', items: projects },
    { key: 'environmentIds', label: 'Select environments', items: environments },
  ]

  return (
    <>
      {fields.map(({ key, label, items }) => (
        <div key={key}>
          <label className="block text-xs font-medium text-slate-600 mb-1">{label}</label>
          <Select<number[]>
            mode="multiple"
            className="w-full"
            aria-label={label}
            value={value[key]}
            onChange={(ids) => onChange({ ...value, [key]: ids })}
            options={items.map((item) => ({ value: item.id, label: item.name }))}
            loading={loading}
            optionFilterProp="label"
            showSearch
            placeholder="Unrestricted"
          />
        </div>
      ))}
    </>
  )
}
