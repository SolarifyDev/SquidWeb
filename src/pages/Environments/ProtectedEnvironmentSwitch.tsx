import React, { useEffect, useState } from 'react';
import { LockOutlined } from '@ant-design/icons';
import { message, Switch } from 'antd';
import { updateEnvironmentProtection, type EnvironmentDto } from 'pages/apis/environment';
import { apiErrorCode, apiErrorMessage, permissionDeniedMessage } from 'utils/apiErrors';

export const PROTECTED_ENVIRONMENT_HELP = 'AI agents need your confirmation in their own tool before changing anything in this environment.';

interface ProtectedEnvironmentSwitchProps {
  environment: { id: number; spaceId: number; name: string; isProtected: boolean };
  onChanged: (environment: EnvironmentDto) => void;
}

function failureText(error: unknown): string {
  if (apiErrorCode(error) === 403) return permissionDeniedMessage(error);

  return apiErrorMessage(error, 'Failed to change the environment protection.');
}

// Saved on its own the moment it is flipped; shows the new state at once and goes back if the server refuses.
export function ProtectedEnvironmentSwitch({ environment, onChanged }: ProtectedEnvironmentSwitchProps) {
  const [checked, setChecked] = useState(environment.isProtected);
  const [saving, setSaving] = useState(false);

  useEffect(() => setChecked(environment.isProtected), [environment.isProtected]);

  const change = async (isProtected: boolean) => {
    setChecked(isProtected);
    setSaving(true);

    try {
      const updated = await updateEnvironmentProtection(environment, isProtected);
      message.success(`${environment.name} is ${isProtected ? 'now protected' : 'no longer protected'}`);
      onChanged(updated);
    } catch (error) {
      setChecked(!isProtected);
      message.error(failureText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-center justify-between gap-4 border-t border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/75 px-5 py-3.5">
      <div className="flex items-start gap-3 min-w-0">
        <span
          className={`mt-0.5 inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border text-[13px] transition-colors ${
            checked
              ? 'border-[var(--sq-border-subtle)] bg-[var(--sq-accent-soft)] text-[var(--sq-accent-text)]'
              : 'border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] text-[var(--sq-text-tertiary)]'
          }`}
          aria-hidden="true"
        >
          <LockOutlined />
        </span>
        <div className="min-w-0">
          <div className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--sq-text-primary)]">Protected environment</div>
          <div className="mt-0.5 text-[12px] leading-relaxed text-[var(--sq-text-tertiary)]">{PROTECTED_ENVIRONMENT_HELP}</div>
        </div>
      </div>
      <Switch aria-label={`Protected environment ${environment.name}`} checked={checked} loading={saving} onChange={(value) => void change(value)} />
    </div>
  );
}
