import { deleteBuiltInPackageVersion, getRecipeRecommendations, listBuiltInPackages, pushBuiltInPackage, type RecipeRecommendations } from 'pages/apis/builtInPackages'
import { deleteAppVersion, pushAppVersion } from 'pages/apis/apps'
import type { DroppedContent } from 'pages/packages/dropEntries'
import { packFolder } from 'pages/packages/packFolder'
import { suggestPackageId } from 'pages/packages/packageUi'
import { freePackageId, packageIdFrom } from './appsModel'

export interface UploadedProject {
  packageId: string
  version: string
  sha256: string
  /** False when the same content was stored before: then it is not this upload's to remove. */
  isNew: boolean
  /** Set when it was uploaded to this app, and not to the space's packages. */
  appId?: number
  recommendations: RecipeRecommendations
}

export function projectNameOf(content: DroppedContent) {
  return suggestPackageId(content.kind === 'archive' ? content.file.name : content.name) || 'app'
}

async function newPackageId(name: string) {
  const wanted = packageIdFrom(name)
  const { packages } = await listBuiltInPackages(wanted, { take: 500 })

  return freePackageId(wanted, (packages ?? []).map((item) => item.packageId))
}

/** Stores the project as a package version and reads what is in it: a new version of an app, or of a package. Without either it becomes a package of its own. */
export async function uploadProject(content: DroppedContent, spaceId: number, options: { appId?: number; packageId?: string; onProgress?: (percent: number) => void; signal?: AbortSignal }): Promise<UploadedProject> {
  const packed = content.kind === 'folder' ? await packFolder(content.files, undefined, options.signal) : { blob: content.file, fileName: content.file.name }

  const sending = { fileName: packed.fileName, signal: options.signal, onProgress: (sent: number, total: number) => options.onProgress?.(total > 0 ? Math.round((sent / total) * 100) : 0) }
  const pushed = options.appId
    ? await pushAppVersion(options.appId, packed.blob, sending)
    : await pushBuiltInPackage(packed.blob, { ...sending, spaceId, packageId: options.packageId ?? (await newPackageId(projectNameOf(content))) })
  const { version, sha256 } = pushed.package

  return { packageId: pushed.package.packageId, version, sha256, isNew: !pushed.deduplicated, appId: options.appId, recommendations: await getRecipeRecommendations(pushed.package.packageId, version) }
}

/** Removes a version that was uploaded to be looked at and never published. Failing is harmless: the package clean-up takes it later. */
export function discardProject(spaceId: number, project: UploadedProject) {
  if (!project.isNew) return Promise.resolve()

  const removed = project.appId ? deleteAppVersion(project.appId, project.version) : deleteBuiltInPackageVersion(spaceId, project.packageId, project.version)

  return removed.then(() => undefined, () => undefined)
}
