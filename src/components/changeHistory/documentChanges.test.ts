import { describe, expect, it } from 'vitest'
import { EventCategory, type EventDto } from 'pages/apis/events'
import { documentEventsByName, readDocumentReferences } from './documentChanges'

function event(id: number, references: Record<string, unknown>, category = EventCategory.DocumentModified): EventDto {
  return {
    id, category, categoryName: '', messageTemplate: '{Document} was modified', referencesJson: JSON.stringify(references),
    spaceId: 1, projectId: null, releaseId: null, deploymentId: null, environmentId: null, machineId: null, serverTaskId: null,
    userId: 1, username: 'alice', establishedWith: 1, establishedWithName: '', userAgent: null, occurred: '2026-11-29T10:00:00Z',
  }
}

describe('document change references', () => {
  it('readsPascalCaseChanges', () => {
    const refs = readDocumentReferences(JSON.stringify({ DocumentType: 'DeploymentAccount', Name: 'aws', Changes: [{ Field: 'Name', OldValue: 'a', NewValue: 'b', IsSecret: false }] }))

    expect(refs).toEqual({ documentType: 'DeploymentAccount', name: 'aws', changes: [{ field: 'Name', oldValue: 'a', newValue: 'b', isSecret: false }] })
  })

  it('neverKeepsTheValueOfASecret', () => {
    const refs = readDocumentReferences(JSON.stringify({ Changes: [{ Field: 'Credentials.secretKey', OldValue: 'leaked-old', NewValue: 'leaked-new', IsSecret: true }] }))

    expect(refs.changes[0]).toEqual({ field: 'Credentials.secretKey', oldValue: null, newValue: null, isSecret: true })
  })

  it('followsTheDocumentBackThroughARename_AndSkipsOtherDocuments', () => {
    const events = [
      event(5, { DocumentType: 'DeploymentAccount', Name: 'prod', Changes: [{ Field: 'Name', OldValue: 'staging', NewValue: 'prod' }] }),
      event(4, { DocumentType: 'DeploymentAccount', Name: 'other' }),
      event(3, { DocumentType: 'Certificate', Name: 'staging' }),
      event(2, { DocumentType: 'DeploymentAccount', Name: 'staging' }),
      event(1, { DocumentType: 'DeploymentAccount', Name: 'staging' }, EventCategory.DocumentCreated),
      event(0, { DocumentType: 'DeploymentAccount', Name: 'staging' }, EventCategory.DeploymentQueued),
    ]

    expect(documentEventsByName(events, 'DeploymentAccount', 'prod').map((e) => e.id)).toEqual([5, 2, 1])
  })
})
