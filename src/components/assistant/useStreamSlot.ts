import { useEffect, useState } from 'react'

/** Without HTTP/2 a browser has six connections for one server: the chat leaves room for its own answer, the page behind it, and a click on Approve. */
export const MAX_CHAT_STREAMS = 2

let taken = 0
const waiting: (() => void)[] = []

function release() {
  const next = waiting.shift()
  if (next) next()
  else taken -= 1
}

/** One of the few streams the chat may have open. True once this caller has it; whoever waits gets it when another one no longer wants it. */
export function useStreamSlot(wants: boolean): boolean {
  const [has, setHas] = useState(false)

  useEffect(() => {
    if (!wants) return

    let isMine = false
    const take = () => {
      isMine = true
      setHas(true)
    }

    if (taken < MAX_CHAT_STREAMS) {
      taken += 1
      take()
    } else {
      waiting.push(take)
    }

    return () => {
      setHas(false)
      if (isMine) release()
      else waiting.splice(waiting.indexOf(take), 1)
    }
  }, [wants])

  return wants && has
}
