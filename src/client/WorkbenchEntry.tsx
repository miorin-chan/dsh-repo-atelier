/**
 * Detail settings for the global VCS workbench.
 */

import { useSyncExternalStore } from 'react'
import type { ComponentType } from 'react'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots'
import type { WorkbenchPreference } from '@miorin/dsh-atelier'
import { KnobRow, KnobsPanel } from '@miorin/dsh-plugin-knobs-ui'

import { GitBranchIcon } from './TurnTail.jsx'

export const PACKAGE_NAME = '@miorin/dsh-repo-atelier'

/** Minimal props of DSH's native Switch primitive when available from the host module table. */
export interface HostSwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
}

/** Accessible switch fallback when the host does not expose `Switch` from ui-primitives. */
function FallbackSwitch({ checked, onChange, label }: HostSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="vcs-ws-switch"
      onClick={() => { onChange(!checked) }}
    >
      <span className="vcs-ws-switch-thumb" aria-hidden="true" />
    </button>
  )
}

export interface WorkbenchDetailSettingsProps {
  view: 'summary' | 'page'
  preference: WorkbenchPreference
  SwitchComponent?: ComponentType<HostSwitchProps>
  t: Translate
}

/** Plugin detail settings panel (`plugins.bundle.config`) following workspace knobs guidelines. */
export function WorkbenchDetailSettings({ view, preference, SwitchComponent, t }: WorkbenchDetailSettingsProps) {
  const enabled = useSyncExternalStore(preference.subscribe, preference.getSnapshot)
  if (view !== 'page') return null
  const label = t('settings.workbenchTitle')
  const SwitchControl = SwitchComponent ?? FallbackSwitch
  return (
    <KnobsPanel
      scope={PACKAGE_NAME}
      heading={t('settings.section')}
      note={t('localOnly')}
      data-dsh-repo-atelier-settings=""
    >
      <KnobRow
        data-dsh-repo-atelier-workbench-setting=""
        icon={<GitBranchIcon size={16} />}
        title={label}
        onTitleClick={() => { preference.setEnabled(!enabled) }}
        description={t('settings.workbenchHint')}
        control={<SwitchControl checked={enabled} onChange={next => { preference.setEnabled(next) }} label={label} />}
      />
    </KnobsPanel>
  )
}
