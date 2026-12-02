export interface GitRepositorySource {
  url: string
  branch: string
  accountId?: number
  includePaths: string[]
  excludePaths: string[]
}

export interface GitRepositoryConfiguration {
  schemaVersion: 1
  channelId: number
  repositories: GitRepositorySource[]
}

export function isGitRepositoryUrl(value: string) {
  if (!/^https:\/\//i.test(value) || /[?#\s\\]/.test(value)) return false
  const authority = value.slice(value.indexOf('//') + 2).split('/')[0]
  if (!authority || authority.includes('@')) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password
  } catch {
    return false
  }
}

export function isGitBranch(value: string) {
  return !!value && value !== '@' && !value.startsWith('-') && !value.startsWith('refs/heads/')
    && !/[\x00-\x20\x7f~^:?*\[\\]/.test(value) && !value.includes('..') && !value.includes('@{')
    && !value.endsWith('.') && value.split('/').every((part) => !!part && !part.startsWith('.') && !part.endsWith('.lock'))
}

export function readGitRepositoryConfiguration(configuration?: Record<string, unknown> | null): GitRepositoryConfiguration {
  const config = configuration as Partial<GitRepositoryConfiguration> | null | undefined
  return {
    schemaVersion: 1,
    channelId: config?.channelId as number,
    repositories: config?.repositories?.map((repository) => ({
      ...repository,
      includePaths: [...(repository.includePaths ?? [])],
      excludePaths: [...(repository.excludePaths ?? [])],
    })) ?? [{ url: '', branch: '', includePaths: [], excludePaths: [] }],
  }
}
