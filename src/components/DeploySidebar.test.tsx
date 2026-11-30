import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import DeploySidebar from './DeploySidebar'

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <DeploySidebar />
      <Where />
    </MemoryRouter>,
  )
}

describe('deploy sidebar', () => {
  it('hasAPackagesLink_UnderManage_AfterLifecycles', () => {
    renderAt('/Spaces-1/projects')

    const labels = Array.from(document.querySelectorAll('nav > *')).map((node) => node.textContent)

    expect(labels.indexOf('Packages')).toBe(labels.indexOf('Lifecycles') + 1)
  })

  it('clickingPackages_OpensTheRepositoryPage', () => {
    renderAt('/Spaces-1/projects')

    fireEvent.click(screen.getByText('Packages'))

    expect(screen.getByTestId('where')).toHaveTextContent('/Spaces-1/library/packages')
  })

  it.each(['/Spaces-1/library/packages', '/Spaces-1/library/packages/Acme.Web'])('isActiveOn_%s', (path) => {
    renderAt(path)

    expect(screen.getByText('Packages').className).toContain('text-squid-blue')
    expect(screen.getByText('Certificates').className).not.toContain('text-squid-blue')
  })
})

describe('deploy sidebar — projects', () => {
  it.each(['/Spaces-1/projects', '/Spaces-1/projects/checkout-service/deployments'])('highlightsProjects_On_%s', (path) => {
    renderAt(path)

    expect(screen.getByText('Projects').getAttribute('aria-current')).toBe('page')
  })
})
