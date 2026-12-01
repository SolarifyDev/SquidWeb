// Pure helpers for the space switcher and the Add Space dialog.

export function normalizeSpaceSlug(name: string): string {
  return name.trim().replace(/\s+/g, '-').replace(/[^a-zA-Z0-9-_]/g, '');
}

export function normalizeIdList(values: number[]): number[] {
  return [...new Set(values.filter((value) => Number.isFinite(value) && value > 0))].sort((a, b) => a - b);
}

export function spaceNameProblem(name: string, existingNames: string[]): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Give the space a name.';
  if (existingNames.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) return `A space named “${trimmed}” already exists.`;
  return null;
}

// Teams the server creates for each space ("Space Owners (…)") are not something a person picks.
export function isAutoSpaceOwnersTeam(name: string | undefined): boolean {
  return (name ?? '').trim().startsWith('Space Owners (');
}

export function formatUserLabel(user: { id: number; displayName?: string; userName?: string }): string {
  const displayName = user.displayName?.trim() ?? '';
  const userName = user.userName?.trim() ?? '';

  if (displayName && userName && displayName !== userName) return `${displayName} (${userName})`;
  return displayName || userName || `User ${user.id}`;
}

// With a single space there is nothing to switch to, so the menu explains spaces instead (Octopus does the same).
export function showsSpacesIntro(spaceCount: number): boolean {
  return spaceCount <= 1;
}
