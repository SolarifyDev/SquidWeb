import { Alert } from 'antd'
import type { ReleaseSelectedPackageDto } from 'pages/apis/release'

/**
 * Why a release cannot be deployed again: one of its built-in packages was uploaded with "Delete after deployment" and its file is gone. Undefined when every
 * package is still stored (and for an older server, which never sends the flag).
 */
export function deployBlockedReason(selectedPackages: ReleaseSelectedPackageDto[] | null | undefined): string | undefined {
  const gone = (selectedPackages ?? []).filter((pkg) => pkg.packageNoLongerStored)

  if (gone.length === 0) return undefined

  const names = gone.map((pkg) => `${pkg.packageReferenceName} ${pkg.version}`).join(', ')

  return `This release's package (${names}) was uploaded with "Delete after deployment" and its file has been removed. Its history stays, but deploying it again needs the same file uploaded again as that version.`
}

export function PackageNoLongerStoredAlert({ reason }: { reason: string | undefined }) {
  if (!reason) return null

  return <Alert data-testid="package-no-longer-stored" className="mb-5" type="warning" showIcon message="Package no longer stored" description={reason} />
}
