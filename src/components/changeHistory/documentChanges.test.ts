import { describe, expect, it } from 'vitest'
import { readDocumentReferences } from './documentChanges'

describe('document change references', () => {
  it('readsPascalCaseChanges', () => {
    const refs = readDocumentReferences(JSON.stringify({ DocumentType: 'DeploymentAccount', Name: 'aws', Changes: [{ Field: 'Name', OldValue: 'a', NewValue: 'b', IsSecret: false }] }))

    expect(refs).toEqual({ documentType: 'DeploymentAccount', name: 'aws', changes: [{ field: 'Name', oldValue: 'a', newValue: 'b', isSecret: false }] })
  })

  it('neverKeepsTheValueOfASecret', () => {
    const refs = readDocumentReferences(JSON.stringify({ Changes: [{ Field: 'Credentials.secretKey', OldValue: 'leaked-old', NewValue: 'leaked-new', IsSecret: true }] }))

    expect(refs.changes[0]).toEqual({ field: 'Credentials.secretKey', oldValue: null, newValue: null, isSecret: true })
  })
})
