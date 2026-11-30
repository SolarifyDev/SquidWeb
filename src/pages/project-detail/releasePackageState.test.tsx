import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PackageNoLongerStoredAlert, deployBlockedReason } from './releasePackageState'

const pkg = (packageReferenceName: string, version: string, packageNoLongerStored?: boolean) => ({ actionName: 'Deploy', packageReferenceName, version, packageNoLongerStored })

describe('deployBlockedReason', () => {
  it('namesEveryPackageWhoseFileIsGone_AndSaysHowToDeployAgain', () => {
    const reason = deployBlockedReason([pkg('Acme.Web', '1.0.0', true), pkg('Acme.Api', '2.0.0', false), pkg('Acme.Job', '3.0.0', true)])

    expect(reason).toContain('(Acme.Web 1.0.0, Acme.Job 3.0.0)')
    expect(reason).toContain('needs the same file uploaded again')
    expect(reason).toContain('Its history stays')
  })

  it('isUndefined_WhenEveryPackageIsStored_OrTheServerIsOlder', () => {
    expect(deployBlockedReason([pkg('Acme.Web', '1.0.0', false)])).toBeUndefined()
    expect(deployBlockedReason([pkg('Acme.Web', '1.0.0')])).toBeUndefined()
    expect(deployBlockedReason(undefined)).toBeUndefined()
  })
})

describe('PackageNoLongerStoredAlert', () => {
  it('showsTheReason', () => {
    render(<PackageNoLongerStoredAlert reason="gone" />)

    expect(screen.getByTestId('package-no-longer-stored')).toHaveTextContent('Package no longer stored')
    expect(screen.getByTestId('package-no-longer-stored')).toHaveTextContent('gone')
  })

  it('rendersNothingWithoutAReason', () => {
    const { container } = render(<PackageNoLongerStoredAlert reason={undefined} />)

    expect(container).toBeEmptyDOMElement()
  })
})
