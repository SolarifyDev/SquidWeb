import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { StarFilled } from '@ant-design/icons';
import { useSpace } from 'contexts/SpaceContext';
import { getFavoriteProjects, subscribeFavoriteProjects, type FavoriteProject } from 'utils/favoriteProjects';
import { SidebarDivider, SidebarGroupLabel, SidebarNavLink, SidebarShell } from 'components/ui/SidebarNav';

type MenuItem =
  | { type: 'link'; label: string; path: string; favorite?: boolean }
  | { type: 'group'; label: string }
  | { type: 'divider' };

function buildMenu(spaceSlug: string, favorites: FavoriteProject[]): MenuItem[] {
  const favoriteItems: MenuItem[] = favorites.length > 0
    ? [
        { type: 'group', label: 'Favorites' },
        ...favorites.map((project): MenuItem => ({
          type: 'link',
          label: project.name,
          path: `/${spaceSlug}/projects/${encodeURIComponent(project.slug || project.name)}`,
          favorite: true,
        })),
        { type: 'divider' },
      ]
    : [];

  return [
    { type: 'link', label: 'Projects', path: `/${spaceSlug}/projects` },
    { type: 'link', label: 'Variable Sets', path: `/${spaceSlug}/library/variables` },

    { type: 'divider' },

    ...favoriteItems,

    { type: 'group', label: 'Infrastructure' },
    { type: 'link', label: 'Overview', path: `/${spaceSlug}/infrastructure/overview` },
    { type: 'link', label: 'Deployment Targets', path: `/${spaceSlug}/deployment/targets` },
    { type: 'link', label: 'Environments', path: `/${spaceSlug}/environments` },
    { type: 'link', label: 'Machine Policies', path: `/${spaceSlug}/infrastructure/machinepolicies` },

    { type: 'divider' },

    { type: 'group', label: 'Manage' },
    { type: 'link', label: 'Accounts', path: `/${spaceSlug}/infrastructure/accounts` },
    { type: 'link', label: 'Certificates', path: `/${spaceSlug}/library/certificates` },
    { type: 'link', label: 'External Feeds', path: `/${spaceSlug}/external/feeds` },
    { type: 'link', label: 'Lifecycles', path: `/${spaceSlug}/lifecycles` },
    { type: 'link', label: 'Packages', path: `/${spaceSlug}/library/packages` },
  ];
}

const DeploySidebar: React.FC = () => {
  const location = useLocation();
  const { space } = useSpace();
  const [favorites, setFavorites] = useState<FavoriteProject[]>(() => getFavoriteProjects(space.slug));

  useEffect(() => {
    const sync = () => setFavorites(getFavoriteProjects(space.slug));
    sync();
    return subscribeFavoriteProjects(sync);
  }, [space.slug]);

  const menu = buildMenu(space.slug, favorites);

  return (
    <SidebarShell label="Deploy navigation">
      {menu.map((item, idx) => {
        if (item.type === 'divider') return <SidebarDivider key={idx} />;
        if (item.type === 'group') return <SidebarGroupLabel key={idx}>{item.label}</SidebarGroupLabel>;

        const isActive = location.pathname === item.path || location.pathname.startsWith(`${item.path}/`);

        return (
          <SidebarNavLink
            key={item.path}
            to={item.path}
            active={isActive}
            icon={item.favorite ? <StarFilled className="text-[11px] text-amber-400 flex-shrink-0" /> : undefined}
          >
            {item.label}
          </SidebarNavLink>
        );
      })}
    </SidebarShell>
  );
};

export default DeploySidebar;
