import { useState } from 'react'
import { DownOutlined, SafetyCertificateOutlined, UpOutlined } from '@ant-design/icons'

/** The program is open source, so a careful person (or their IT) can read it before running it. */
const SOURCE_URL = 'https://github.com/SolarifyDev/squid-agent-plugins'

const FLOW = [
  { title: 'Squid', text: 'holds your question' },
  { title: 'Small program on your computer', text: 'asks Squid for it and passes it on' },
  { title: 'Your AI tool', text: 'answers, using only Squid\'s tools' },
]

// Every line is a promise the connector keeps and tests (squid-agent-plugins, "answer in Squid with your own AI tool"): change both together.
const PROMISES = [
  { title: 'Squid cannot control your computer', text: 'The program calls Squid and opens nothing to your network. Squid sends it questions, never commands to run.' },
  { title: 'Your files and terminal are off limits', text: 'The AI tool starts in an empty folder. When it tries to open your files or run a command, it is refused.' },
  { title: 'Checked before it can answer', text: 'Each AI tool must first pass a safety check on your computer. One that acts without asking is stopped and blocked until it passes again.' },
  { title: 'Your AI sign-in stays with you', text: 'You sign in with the AI tool itself. Squid never sees your password or your subscription.' },
  { title: 'It can do no more in Squid than you can', text: 'It works with your Squid permissions, and a change that needs approval waits for yours.' },
  { title: 'Stop whenever you like', text: 'It needs no administrator rights and never starts by itself. Close its window to stop it, or remove the computer here to cut it off.' },
]

/** How answering on a person's own computer works and what it cannot do, for somebody deciding whether to run the program. */
export function ComputerSafety({ defaultOpen = false, className = '' }: { defaultOpen?: boolean; className?: string }) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <section className={`rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] text-left ${className}`} data-testid="computer-safety">
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="flex w-full cursor-pointer items-center gap-2.5 rounded-[14px] border-0 bg-transparent px-4 py-3 text-left">
        <SafetyCertificateOutlined className="text-[16px] text-emerald-600" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-semibold text-[var(--sq-text-primary)]">Is it safe to run this?</span>
          <span className="block text-[12.5px] text-[var(--sq-text-secondary)]">The AI tool is blocked from opening your files or running commands. See how it works.</span>
        </span>
        {open ? <UpOutlined className="text-[11px] text-[var(--sq-text-tertiary)]" aria-hidden /> : <DownOutlined className="text-[11px] text-[var(--sq-text-tertiary)]" aria-hidden />}
      </button>

      {open ? (
        <div className="space-y-4 border-0 border-t border-solid border-[var(--sq-border-hairline)] px-4 py-4">
          <ol className="m-0 grid list-none gap-2 p-0 sm:grid-cols-3" aria-label="How it works">
            {FLOW.map((step, index) => (
              <li key={step.title} className="rounded-lg bg-[var(--sq-bg-subtle)] px-3 py-2.5 text-[12.5px] leading-snug text-[var(--sq-text-secondary)]">
                <span className="block font-semibold text-[var(--sq-text-primary)]">{index + 1}. {step.title}</span>
                {step.text}
              </li>
            ))}
          </ol>

          <dl className="m-0 grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {PROMISES.map((promise) => (
              <div key={promise.title}>
                <dt className="text-[13px] font-semibold text-[var(--sq-text-primary)]">{promise.title}</dt>
                <dd className="m-0 mt-0.5 text-[12.5px] leading-relaxed text-[var(--sq-text-secondary)]">{promise.text}</dd>
              </div>
            ))}
          </dl>

          <p className="m-0 text-[12.5px] leading-relaxed text-[var(--sq-text-secondary)]">
            Good to know: your questions, and the Squid data needed to answer them, go to your AI tool&apos;s provider, as they do whenever you use that tool. The program is open source, so you can{' '}
            <a href={SOURCE_URL} target="_blank" rel="noreferrer" className="text-[var(--sq-accent-text)] underline">read the code</a> before you run it.
          </p>
        </div>
      ) : null}
    </section>
  )
}
