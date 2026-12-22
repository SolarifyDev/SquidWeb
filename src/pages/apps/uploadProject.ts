import { deleteBuiltInPackageVersion, getRecipeRecommendations, listBuiltInPackages, pushBuiltInPackage, type RecipeRecommendations } from 'pages/apis/builtInPackages'
import type { DroppedContent } from 'pages/packages/dropEntries'
import { packFolder } from 'pages/packages/packFolder'
import { suggestPackageId } from 'pages/packages/packageUi'
import { freePackageId, packageIdFrom } from './appsModel'

export interface UploadedProject {
  packageId: string
  version: string
  /** False when the same content was stored before: then it is not this upload's to remove. */
  isNew: boolean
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

/** Stores the project as a package version and reads what is in it. Without a package id it becomes a package of its own. */
export async function uploadProject(content: DroppedContent, spaceId: number, options: { packageId?: string; onProgress?: (percent: number) => void; signal?: AbortSignal }): Promise<UploadedProject> {
  const packageId = options.packageId ?? (await newPackageId(projectNameOf(content)))
  const packed = content.kind === 'folder' ? await packFolder(content.files, undefined, options.signal) : { blob: content.file, fileName: content.file.name }

  const pushed = await pushBuiltInPackage(packed.blob, {
    spaceId,
    fileName: packed.fileName,
    packageId,
    signal: options.signal,
    onProgress: (sent, total) => options.onProgress?.(total > 0 ? Math.round((sent / total) * 100) : 0),
  })
  const { version } = pushed.package

  return { packageId: pushed.package.packageId, version, isNew: !pushed.deduplicated, recommendations: await getRecipeRecommendations(pushed.package.packageId, version) }
}

/** Removes a version that was uploaded to be looked at and never published. Failing is harmless: the package clean-up takes it later. */
export function discardProject(spaceId: number, project: UploadedProject) {
  if (!project.isNew) return Promise.resolve()

  return deleteBuiltInPackageVersion(spaceId, project.packageId, project.version).then(() => undefined, () => undefined)
}
