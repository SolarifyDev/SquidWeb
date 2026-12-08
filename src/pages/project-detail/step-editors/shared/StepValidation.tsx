import React, { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { ExclamationCircleFilled } from '@ant-design/icons'

export interface StepFieldIssue {
  /** Matches `CollapsibleSection` `sectionId` so the section auto-expands & highlights. */
  sectionId: string
  /** Matches `StepField` `fieldId` for inline error & auto-focus. */
  fieldId?: string
  /** Human-readable field / section name shown in the top summary banner. */
  label: string
  /** Actionable guidance telling the user exactly what to fill in. */
  message: string
}

export interface StepValidationContextValue {
  issues: StepFieldIssue[]
  attempt: number
  sectionError: (sectionId: string) => string | undefined
  fieldError: (fieldId: string) => string | undefined
  jumpToIssue: (issue: StepFieldIssue) => void
}

const NOOP_CONTEXT: StepValidationContextValue = {
  issues: [],
  attempt: 0,
  sectionError: () => undefined,
  fieldError: () => undefined,
  jumpToIssue: () => {},
}

export const StepValidationContext = createContext<StepValidationContextValue>(NOOP_CONTEXT)

export function useStepValidationContext(): StepValidationContextValue {
  return useContext(StepValidationContext)
}

function focusAndReveal(issue: StepFieldIssue) {
  window.setTimeout(() => {
    const fieldTarget = issue.fieldId
      ? document.querySelector<HTMLElement>(`[data-field-id="${CSS.escape(issue.fieldId)}"]`)
      : null
    const sectionTarget = document.querySelector<HTMLElement>(
      `[data-section-id="${CSS.escape(issue.sectionId)}"]`,
    )
    const target = fieldTarget ?? sectionTarget
    if (!target) return

    target.scrollIntoView({ behavior: 'smooth', block: 'center' })

    const focusable = target.querySelector<HTMLElement>(
      'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), [contenteditable="true"], .ant-select-selection-search-input, button:not([disabled])',
    )
    if (focusable && typeof focusable.focus === 'function') {
      try {
        focusable.focus({ preventScroll: true })
      } catch {
        focusable.focus()
      }
    }
  }, 140)
}

/**
 * Shared validation controller for step & resource forms:
 * - Collects all missing required fields at once (never stops at the first obscure toast).
 * - Automatically expands every collapsed section containing an error.
 * - Smoothly scrolls & focuses the first missing field.
 * - Clears field/section errors immediately as the user fills them in.
 */
export function useStepValidation() {
  const [issues, setIssues] = useState<StepFieldIssue[]>([])
  const [attempt, setAttempt] = useState(0)

  const reportIssues = useCallback((nextIssues: StepFieldIssue[]) => {
    setIssues(nextIssues)
    setAttempt((n) => n + 1)
    if (nextIssues.length > 0) {
      focusAndReveal(nextIssues[0])
    }
  }, [])

  const clearField = useCallback((fieldId: string) => {
    setIssues((prev) => {
      if (prev.length === 0) return prev
      const next = prev.filter((item) => item.fieldId !== fieldId)
      return next.length === prev.length ? prev : next
    })
  }, [])

  const clearSection = useCallback((sectionId: string) => {
    setIssues((prev) => {
      if (prev.length === 0) return prev
      const next = prev.filter((item) => item.sectionId !== sectionId)
      return next.length === prev.length ? prev : next
    })
  }, [])

  const clearAll = useCallback(() => {
    setIssues((prev) => (prev.length === 0 ? prev : []))
  }, [])

  const sectionError = useCallback(
    (sectionId: string) => issues.find((item) => item.sectionId === sectionId)?.message,
    [issues],
  )

  const fieldError = useCallback(
    (fieldId: string) => issues.find((item) => item.fieldId === fieldId)?.message,
    [issues],
  )

  const jumpToIssue = useCallback((issue: StepFieldIssue) => {
    setAttempt((n) => n + 1)
    focusAndReveal(issue)
  }, [])

  const contextValue = useMemo<StepValidationContextValue>(
    () => ({ issues, attempt, sectionError, fieldError, jumpToIssue }),
    [issues, attempt, sectionError, fieldError, jumpToIssue],
  )

  return {
    issues,
    attempt,
    reportIssues,
    clearField,
    clearSection,
    clearAll,
    sectionError,
    fieldError,
    jumpToIssue,
    contextValue,
  }
}

/**
 * Calm, actionable validation summary shown at the top of a form when Save fails validation.
 * Each missing field is a one-click jump chip that expands its section and focuses the input.
 */
export const StepValidationBanner: React.FC<{
  issues: StepFieldIssue[]
  onJump: (issue: StepFieldIssue) => void
}> = ({ issues, onJump }) => {
  if (issues.length === 0) return null

  return (
    <div
      role="alert"
      className="sq-data-enter mb-4 rounded-[12px] border border-rose-200/90 bg-rose-50/80 px-4 py-3.5 text-[#881337] shadow-[0_1px_2px_rgba(217,45,32,0.05)]"
    >
      <div className="flex items-start gap-2.5">
        <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-[15px] text-[#d92d20]" />
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#9f1239]">
            {issues.length === 1
              ? 'Please complete 1 required field before saving'
              : `Please complete ${issues.length} required fields before saving`}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {issues.map((issue, idx) => (
              <button
                key={`${issue.sectionId}-${issue.fieldId ?? idx}`}
                type="button"
                onClick={() => onJump(issue)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200/90 bg-white px-2.5 py-1 text-left text-[12px] text-[#9f1239] shadow-[0_1px_1px_rgba(217,45,32,0.04)] transition-colors hover:border-rose-300 hover:bg-rose-50 cursor-pointer"
              >
                <span className="font-semibold whitespace-nowrap">{issue.label}</span>
                <span className="text-rose-400">·</span>
                <span className="text-[#be123c]">{issue.message}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

interface StepFieldProps {
  label?: React.ReactNode
  required?: boolean
  hint?: React.ReactNode
  error?: string
  fieldId?: string
  children: React.ReactNode
}

/** Foolproof form field wrapper: clear label, subtle required dot, plain-English hint, inline alert. */
export const StepField: React.FC<StepFieldProps> = ({
  label,
  required,
  hint,
  error,
  fieldId,
  children,
}) => {
  return (
    <div
      data-field-id={fieldId}
      className={error ? 'sq-field-invalid' : undefined}
    >
      {label ? (
        <label
          className={`mb-1.5 flex items-center gap-1 text-[12.5px] font-medium text-[#3f3f46] ${
            required ? "after:content-['*'] after:text-[#d92d20] after:font-semibold" : ''
          }`}
        >
          {label}
        </label>
      ) : null}
      {children}
      {error ? (
        <div role="alert" className="mt-1.5 flex items-center gap-1.5 text-[12px] font-medium text-[#d92d20] sq-data-enter">
          <ExclamationCircleFilled className="text-[11px] flex-shrink-0" />
          <span>{error}</span>
        </div>
      ) : hint ? (
        <p className="mb-0 mt-1.5 text-[12px] leading-relaxed text-[#71717a]">{hint}</p>
      ) : null}
    </div>
  )
}
