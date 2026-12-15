import { Suspense, lazy, useState } from 'react'
import { Button } from 'antd'
import { RobotOutlined } from '@ant-design/icons'

const AssistantDrawer = lazy(() => import('./AssistantDrawer'))

/** The header button that opens the assistant's drawer. The drawer (and the markdown it renders with) loads the first time it is opened. */
export default function AssistantPanel() {
  const [open, setOpen] = useState(false)
  const [everOpened, setEverOpened] = useState(false)

  const toggle = () => {
    setEverOpened(true)
    setOpen((current) => !current)
  }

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
