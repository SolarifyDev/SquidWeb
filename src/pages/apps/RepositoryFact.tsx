import { useState } from 'react'
import { message, Modal } from 'antd'
import { removeAppAccessToken, type AppDetail, type AppSource } from 'pages/apis/apps'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { timeAgo } from './appsModel'
import { startPublish, type Started } from './setups'

interface RepositoryFactProps {
  app: AppDetail
  source: AppSource
  spaceId: number
  /** Absent while nothing can be published from it, or not by this reader. */
  onPublished: ((started: Started) => void) | null
  onChanged: () => void
}

function givenOf({ accessTokenGivenBy: by, accessTokenDate: date }: AppSource) {
  const said = [by ? `by ${by}` : '', date ? timeAgo(date) : ''].filter(Boolean).join(' ')

  return said ? `, given ${said}` : ''
}

/** Where the app comes from, what it holds now in one click, and the access token Squid keeps for it. */
export function RepositoryFact({ app, source, spaceId, onPublished, onChanged }: RepositoryFactProps) {
  const [starting, setStarting] = useState(false)
  const { address } = source

  const publish = async () => {
    if (!address || !onPublished) return
    setStarting(true)

    try {
      onPublished(await startPublish({ spaceId, projectId: app.projectId, sourceAddress: address }))
    } catch (error) {
      message.error(apiErrorMessage(error, 'Publishing could not be started.'))
      setStarting(false)
    }
  }

  const remove = () => {
    Modal.confirm({
      title: 'Remove the access token?',
      content: `${app.name} stays as it is. To publish from this repository again, Squid needs a token again. The token itself stays valid until you withdraw it at the repository’s host.`,
      okText: 'Remove it',
      centered: true,
      onOk: async () => {
        try {
          await removeAppAccessToken(app.projectId)
          onChanged()
        } catch (error) {
          message.error(apiErrorMessage(error, 'It could not be removed.'))
        }
      },
    })
  }

  return (
    <>
      {address ? <a className="break-all" href={address} target="_blank" rel="noopener noreferrer">{address.replace(/^https:\/\//, '')}</a> : null}
      {source.hasAccessToken ? (
        <span className="apps-muted block">
          {source.accessTokenRefusedDate ? `The repository’s host refuses the access token Squid keeps${givenOf(source)}. Publish from there again to give another one.` : `Squid keeps an access token for it${givenOf(source)}.`}{' '}
          <button type="button" className="cursor-pointer border-0 bg-transparent p-0 underline" onClick={remove}>Remove the token</button>
        </span>
      ) : null}
      {address && onPublished ? <span className="mt-2 block"><button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" disabled={starting} onClick={() => void publish()}>{starting ? 'Starting…' : 'Publish what it holds now'}</button></span> : null}
    </>
  )
}
