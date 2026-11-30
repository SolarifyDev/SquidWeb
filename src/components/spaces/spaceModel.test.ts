import { formatUserLabel, isAutoSpaceOwnersTeam, normalizeIdList, normalizeSpaceSlug, showsSpacesIntro, spaceNameProblem } from './spaceModel';

describe('spaceModel', () => {
  it.each([
    ['Team Alpha', 'Team-Alpha'],
    ['  Ops & Infra! ', 'Ops--Infra'],
    ['', ''],
  ])('slug of %j → %j', (name, slug) => {
    expect(normalizeSpaceSlug(name)).toBe(slug);
  });

  it.each([
    ['', 'Give the space a name.'],
    ['default', 'A space named “default” already exists.'],
    ['Payments', null],
  ])('name %j → %s', (name, problem) => {
    expect(spaceNameProblem(name, ['Default'])).toBe(problem);
  });

  it('cleans id lists and recognises generated owner teams', () => {
    expect(normalizeIdList([3, 1, 3, 0, -2, Number.NaN])).toEqual([1, 3]);
    expect(isAutoSpaceOwnersTeam('Space Owners (Default)')).toBe(true);
    expect(isAutoSpaceOwnersTeam('Developers')).toBe(false);
  });

  it.each([
    [{ id: 1, displayName: 'Mars', userName: 'mars' }, 'Mars (mars)'],
    [{ id: 2, displayName: 'Mars', userName: 'Mars' }, 'Mars'],
    [{ id: 3 }, 'User 3'],
  ])('user label %o → %s', (user, label) => {
    expect(formatUserLabel(user)).toBe(label);
  });

  it.each([[0, true], [1, true], [2, false]])('%s spaces → intro %s', (count, intro) => {
    expect(showsSpacesIntro(count)).toBe(intro);
  });
});
