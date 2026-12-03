import React, { useEffect, useState } from 'react';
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
    <div className="flex items-center justify-between gap-4 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
      <div>
        <div className="text-[13px] font-medium text-slate-700">Protected environment</div>
        <div className="text-xs text-slate-500">{PROTECTED_ENVIRONMENT_HELP}</div>
      </div>
      <Switch aria-label={`Protected environment ${environment.name}`} checked={checked} loading={saving} onChange={(value) => void change(value)} />
    </div>
  );
}
