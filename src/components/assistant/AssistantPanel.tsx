import { Suspense, lazy, useEffect, useState } from 'react'
import { Button } from 'antd'
import { RobotOutlined } from '@ant-design/icons'
import { getAssistantAvailability } from 'pages/apis/assistantConversation'

const AssistantDrawer = lazy(() => import('./AssistantDrawer'))

/**
 * The header button that opens the assistant's drawer. The drawer (and the markdown it renders with) loads the first time it is opened.
 * The button shows only when the server says the assistant is available: any failure (an older server without the route, the network)
 * keeps it hidden without a word.
 */
export default function AssistantPanel() {
  const [available, setAvailable] = useState(false)
  const [open, setOpen] = useState(false)
  const [everOpened, setEverOpened] = useState(false)

  useEffect(() => {
    let current = true

    getAssistantAvailability().then((result) => current && setAvailable(result), () => {})

    return () => { current = false }
  }, [])

  const toggle = () => {
    setEverOpened(true)
    setOpen((current) => !current)
  }

  if (!available) return null

  return (
    <>
      <Button type="text" icon={<RobotOutlined />} aria-label="Assistant" aria-pressed={open} title="Assistant" onClick={toggle} />
      {everOpened ? (
        <Suspense fallback={null}>
          <AssistantDrawer open={open} onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  )
}
