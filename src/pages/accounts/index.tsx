import React, { useEffect, useMemo, useState } from 'react';
import { Dropdown, message } from 'antd';
import type { MenuProps } from 'antd';
import { DownOutlined, KeyOutlined, PlusOutlined } from '@ant-design/icons';
import { accountTypeIcon } from './accountIcons';
import { useNavigate } from 'react-router-dom';
import { EmptyState, ListGroup, ListPage, ListSearch, ListSkeleton, NoMatches, ResourceRow } from 'components/listPage/ListPage';
import { matchesQuery } from 'components/listPage/listModel';
import { useSpace } from 'contexts/SpaceContext';
import { getEnvironments } from 'pages/apis/environment';
import { DeploymentAccountDto, getDeploymentAccounts } from 'pages/apis/deploymentAccount';
import { peekViewCache, writeViewCache } from 'utils/readCache';

type AccountGroupTitle =
  | 'Azure Accounts'
  | 'AWS Accounts'
  | 'Usernames/Passwords'
  | 'Tokens'
  | 'Client Certificates'
  | 'SSH Key Pairs'
  | 'Other Accounts';

type DeploymentAccountLike = DeploymentAccountDto & {
  description?: string;
  notes?: string;
  environmentNames?: unknown;
  environments?: unknown;
  environmentIds?: unknown;
  scopes?: unknown;
};

interface AccountViewModel {
  id: number;
  name: string;
  slug: string;
  accountType: number;
  description?: string;
  environments: string[];
}

const GROUP_ORDER: AccountGroupTitle[] = [
  'Azure Accounts',
  'AWS Accounts',
  'Usernames/Passwords',
  'Tokens',
  'Client Certificates',
  'SSH Key Pairs',
  'Other Accounts',
];

function getGroupTitle(accountType: number): AccountGroupTitle {
  switch (accountType) {
    case 4:
    case 5:
    case 9:
      return 'Azure Accounts';
    case 6:
    case 7:
    case 11:
      return 'AWS Accounts';
    case 1:
      return 'Usernames/Passwords';
    case 3:
      return 'Tokens';
    case 8:
      return 'Client Certificates';
    case 2:
      return 'SSH Key Pairs';
    default:
      return 'Other Accounts';
  }
}

function readStringArray(input: unknown): string[] {
  if (Array.isArray(input)) {
    return input
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && 'name' in item && typeof (item as { name?: unknown }).name === 'string') {
          return (item as { name: string }).name;
        }
        return '';
      })
      .map((value) => value.trim())
      .filter(Boolean);
  }

  if (typeof input === 'string') {
    return input
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  }

  return [];
}

function readNumberArray(input: unknown): number[] {
  if (Array.isArray(input)) {
    return input
      .map((item) => Number(item))
      .filter((value) => Number.isFinite(value));
  }

  if (typeof input === 'string') {
    return input
      .split(',')
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isFinite(value));
  }

  return [];
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const raw of values) {
    const value = raw.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(value);
  }
  return output;
}

function extractEnvironmentNames(account: DeploymentAccountLike, envById: Map<number, string>): string[] {
  const explicitNameCandidates: unknown[] = [
    account.environmentNames,
    account.environments,
  ];

  const explicitNames = explicitNameCandidates.flatMap((candidate) => readStringArray(candidate));
  if (explicitNames.length > 0) {
    return unique(explicitNames);
  }

  const environmentIdCandidates: unknown[] = [
    account.environmentIds,
  ];
  const ids = environmentIdCandidates.flatMap((candidate) => readNumberArray(candidate));
  if (ids.length > 0) {
    return unique(ids.map((id) => envById.get(id) ?? `Environment-${id}`));
  }

  if (Array.isArray(account.scopes)) {
    const scopeNames = (account.scopes as Array<Record<string, unknown>>)
      .filter((scope) => {
        const scopeType = scope.scopeType;
        if (typeof scopeType === 'string') {
          return scopeType.toLowerCase().includes('environment');
        }
        if (typeof scopeType === 'number') {
          return scopeType === 1;
        }
        return false;
      })
      .map((scope) => String(scope.scopeValue ?? '').trim())
      .filter(Boolean);
    return unique(scopeNames);
  }

  return [];
}

function extractDescription(account: DeploymentAccountLike): string | undefined {
  const directDescription = String(account.description ?? '').trim();
  if (directDescription) return directDescription;

  const notes = String(account.notes ?? '').trim();
  if (notes) return notes;

  const credentials = account.credentials as Record<string, unknown> | null | undefined;
  if (!credentials) return undefined;

  if (account.accountType === 1) {
    const username = String(credentials.username ?? '').trim();
    return username ? `Username: ${username}` : undefined;
  }
  if (account.accountType === 2) {
    const username = String(credentials.username ?? '').trim();
    return username ? `Username: ${username}` : undefined;
  }
  if (account.accountType === 6 || account.accountType === 7) {
    const accessKey = String(credentials.accessKey ?? '').trim();
    return accessKey ? `Access Key: ${accessKey}` : undefined;
  }
  if (account.accountType === 5 || account.accountType === 9) {
    const subscriptionNumber = String(credentials.subscriptionNumber ?? '').trim();
    return subscriptionNumber ? `Subscription: ${subscriptionNumber}` : undefined;
  }
  if (account.accountType === 10) {
    const jsonKeyHasValue = Boolean(credentials.jsonKeyHasValue);
    return jsonKeyHasValue ? 'JSON key file configured' : undefined;
  }

  return undefined;
}

const addAccountMenuLabelByKey: Record<string, string> = {
  '12': 'OpenClaw Gateway',
  '11': 'AWS OIDC',
  '10': 'Google Cloud',
  '9': 'Azure OIDC',
  '8': 'Client Certificate',
  '7': 'AWS Role',
  '6': 'AWS Account',
  '5': 'Azure Service Principal',
  '4': 'Azure Subscription',
  '2': 'SSH Key Pair',
  '1': 'Username/Password',
  '3': 'Token',
};

const addAccountMenuItems: MenuProps['items'] = [
  { key: '12', label: 'OpenClaw Gateway' },
  { key: '5', label: 'Azure Service Principal' },
  { key: '6', label: 'AWS Account' },
  { key: '7', label: 'AWS Role' },
  { key: '9', label: 'Azure OIDC' },
  { key: '11', label: 'AWS OIDC' },
  { key: '10', label: 'Google Cloud' },
  { key: '1', label: 'Username/Password' },
  { key: '3', label: 'Token' },
  { key: '8', label: 'Client Certificate' },
  { key: '2', label: 'SSH Key Pair' },
  { key: '4', label: 'Azure Subscription (not supported)' },
];

function accountMatches(account: AccountViewModel, query: string): boolean {
  return matchesQuery(query, account.name, account.description, ...account.environments);
}

function groupAccounts(accounts: AccountViewModel[]) {
  const grouped = new Map<AccountGroupTitle, AccountViewModel[]>();

  for (const account of accounts) {
    const group = getGroupTitle(account.accountType);
    grouped.set(group, [...(grouped.get(group) ?? []), account]);
  }

  return GROUP_ORDER.map((title) => ({ title, items: (grouped.get(title) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name)) })).filter((section) => section.items.length > 0);
}

function environmentSummary(environments: string[]): string {
  return environments.length === 0 ? 'All environments' : environments.join(', ');
}

const AccountsPage: React.FC = () => {
  const navigate = useNavigate();
  const { space } = useSpace();
  const cacheKey = `accounts:${space.id}`;
  const initialCached = peekViewCache<AccountViewModel[]>(cacheKey);

  const [loading, setLoading] = useState(() => !initialCached);
  const [accounts, setAccounts] = useState<AccountViewModel[]>(() => initialCached ?? []);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let mounted = true;
    const warm = peekViewCache<AccountViewModel[]>(cacheKey);
    if (warm) {
      setAccounts(warm);
      setLoading(false);
    }

    const load = async () => {
      if (!warm) setLoading(true);
      try {
        const [accountRes, envRes] = await Promise.all([
          getDeploymentAccounts({ pageSize: 1000, spaceId: space.id }),
          getEnvironments({ pageSize: 1000, spaceId: space.id }, warm ? { silentLoading: true } : undefined),
        ]);

        if (!mounted) return;

        const envById = new Map<number, string>();
        for (const env of envRes.environments ?? []) {
          envById.set(env.id, env.name);
        }

        const mapped: AccountViewModel[] = (accountRes.deploymentAccounts ?? []).map((item) => {
          const account = item as DeploymentAccountLike;
          return {
            id: account.id,
            name: account.name,
            slug: account.slug || `Accounts-${account.id}`,
            accountType: account.accountType,
            description: extractDescription(account),
            environments: extractEnvironmentNames(account, envById),
          };
        });

        writeViewCache(cacheKey, mapped);
        setAccounts(mapped);
      } catch (error) {
        console.error('Failed to load accounts', error);
        if (mounted && !warm) {
          setAccounts([]);
          message.error('Failed to load accounts');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };

    void load();
    return () => {
      mounted = false;
    };
  }, [space.id, cacheKey]);

  const groupedAccounts = useMemo(() => groupAccounts(accounts.filter((account) => accountMatches(account, query))), [accounts, query]);

  const handleAddMenuClick: MenuProps['onClick'] = ({ key }) => {
    const accountTypeKey = String(key);
    if (
      accountTypeKey === '1'
      || accountTypeKey === '2'
      || accountTypeKey === '3'
      || accountTypeKey === '5'
      || accountTypeKey === '6'
      || accountTypeKey === '10'
      || accountTypeKey === '12'
    ) {
      navigate(`/${space.slug}/infrastructure/accounts/create?accountType=${accountTypeKey}`);
      return;
    }

    const label = addAccountMenuLabelByKey[accountTypeKey] ?? 'Account';
    message.info(`Add ${label} is not implemented yet.`);
  };

  const addButton = (
    <Dropdown menu={{ items: addAccountMenuItems, onClick: handleAddMenuClick }} trigger={['click']} placement="bottomRight">
      <button type="button" className="sq-btn sq-btn-primary"><PlusOutlined />Add Account<DownOutlined style={{ fontSize: 10 }} /></button>
    </Dropdown>
  );

  const renderBody = () => {
    if (loading) return <ListSkeleton />;
    if (accounts.length === 0) return <EmptyState icon={<KeyOutlined />} title="No accounts yet" description="Accounts hold the credentials steps use to reach cloud providers and servers — Azure, AWS, Google Cloud, SSH keys, tokens and more." action={addButton} />;
    if (groupedAccounts.length === 0) return <NoMatches query={query} onClear={() => setQuery('')} />;

    return groupedAccounts.map((section) => (
      <ListGroup key={section.title} title={section.title} count={section.items.length}>
        {section.items.map((account) => (
          <ResourceRow
            key={account.id}
            to={`/${space.slug}/infrastructure/accounts/${account.slug}`}
            icon={accountTypeIcon(account.accountType)}
            title={account.name}
            description={account.description}
            meta={<span className="max-w-[260px] truncate">{environmentSummary(account.environments)}</span>}
          />
        ))}
      </ListGroup>
    ));
  };

  return (
    <ListPage
      title="Accounts"
      description="Credentials that deployment steps use to authenticate with cloud providers, servers and services."
      actions={addButton}
      toolbar={accounts.length > 0 ? <ListSearch value={query} onChange={setQuery} placeholder="Filter by name, detail or environment…" /> : undefined}
    >
      {renderBody()}
    </ListPage>
  );
};

export default AccountsPage;
