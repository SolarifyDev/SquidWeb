import { apiV2, deleteEach, getPage, pageWindow, type RequestConfig } from 'utils/request'

export interface CertificateDto {
  id: number
  spaceId: number
  name: string
  notes: string
  certificateDataFormat: number
  passwordHasValue: boolean
  thumbprint: string
  subjectDistinguishedName: string
  subjectCommonName: string
  issuerDistinguishedName: string
  issuerCommonName: string
  selfSigned: boolean
  notAfter: string
  notBefore: string
  isExpired: boolean
  hasPrivateKey: boolean
  version: number
  serialNumber: string
  signatureAlgorithmName: string
  subjectAlternativeNames: string[]
  environmentIds: number[]
  archived?: string | null
  replacedBy?: number | null
  lastModifiedOn?: string | null
  lastModifiedBy?: string
}

export interface GetCertificatesRequest {
  pageIndex?: number
  pageSize?: number
  spaceId?: number
}

export interface GetCertificatesResponseData {
  count: number
  certificates: CertificateDto[]
}

export async function getCertificates(params?: GetCertificatesRequest, config?: RequestConfig): Promise<GetCertificatesResponseData> {
  const filters = params?.spaceId ? { spaceId: params.spaceId } : {}
  const page = await getPage<CertificateDto>('/v2/certificates', pageWindow(params?.pageIndex ?? 1, params?.pageSize ?? 1000), filters, config)

  return { count: page.totalCount, certificates: page.items }
}

export interface CreateCertificateCommand {
  name: string
  commonName?: string | null
  notes: string
  certificateData?: string | null
  password?: string | null
  environmentIds: number[]
  spaceId: number
  keyType?: number
  validityDays?: number
  subjectAlternativeNames?: string[]
}

export function createCertificate(command: CreateCertificateCommand) {
  return apiV2.post<{ certificate: CertificateDto }>('/v2/certificates', command)
    .then((res) => res.certificate)
}

export interface DeleteCertificatesCommand {
  ids: number[]
}

export interface DeleteCertificatesResponseData {
  failIds: number[]
}

/** One canonical DELETE per id; ids the server did not find come back as failIds, as the legacy bulk delete answered. */
export function deleteCertificates(command: DeleteCertificatesCommand): Promise<DeleteCertificatesResponseData> {
  return deleteEach(command.ids, (id) => `/v2/certificates/${id}`)
}
