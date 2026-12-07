import React, { useState } from 'react';
import PageContainer from 'components/PageContainer';
import { EmptyState, ListHeader } from 'components/listPage/ListPage';
import {
  Select,
  Checkbox,
  Modal,
  Radio,
  Collapse,
  Input,
  message,
} from 'antd';
import {
  CodeOutlined,
  FilterOutlined,
  CopyOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons';

const { TextArea } = Input;

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'running', label: 'Running' },
  { key: 'waiting', label: 'Waiting' },
  { key: 'needsApproval', label: 'Needs Approval' },
  { key: 'completed', label: 'Completed' },
] as const;

const TASK_STATE_OPTIONS = [
  { value: 'all', label: 'All task states' },
  { value: 'executing', label: 'Executing' },
  { value: 'queued', label: 'Queued' },
  { value: 'success', label: 'Success' },
  { value: 'failed', label: 'Failed' },
  { value: 'canceled', label: 'Canceled' },
  { value: 'timedout', label: 'Timed out' },
];

const SCRIPT_LANGUAGES = [
  { value: 'PowerShell', label: 'PowerShell' },
  { value: 'Bash', label: 'Bash' },
  { value: 'Python', label: 'Python' },
  { value: 'C#', label: 'C#' },
  { value: 'F#', label: 'F#' },
];

const Tasks: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>('all');
  const [taskState, setTaskState] = useState('all');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [showScriptConsole, setShowScriptConsole] = useState(false);
  const [awaitingManual, setAwaitingManual] = useState(false);
  const [includeSystem, setIncludeSystem] = useState(false);
  const [hasWarnings, setHasWarnings] = useState(false);
  const [dateField, setDateField] = useState<string | undefined>(undefined);

  // Script Console states
  const [targetType, setTargetType] = useState('individual');
  const [selectedTargets, setSelectedTargets] = useState<string[]>([]);
  const [scriptLanguage, setScriptLanguage] = useState('Bash');
  const [scriptBody, setScriptBody] = useState('');

  const handleReset = () => {
    setAwaitingManual(false);
    setIncludeSystem(false);
    setHasWarnings(false);
    setTaskState('all');
    setDateField(undefined);
  };

  const handleRunScript = () => {
    if (!scriptBody.trim()) {
      message.warning('Enter a script before running.');
      return;
    }
    message.info('Script execution has been queued.');
    setShowScriptConsole(false);
  };

  const handleCopyToClipboard = async () => {
    if (!scriptBody) return;
    try {
      await navigator.clipboard.writeText(scriptBody);
      message.success('Copied to clipboard');
    } catch {
      message.error('Could not copy to clipboard');
    }
  };

  return (
    <PageContainer>
      <ListHeader
        title="Tasks"
        description="Monitor deployments, health checks and background operations across your spaces."
        actions={
          <button
            type="button"
            className="sq-btn sq-btn-primary"
            onClick={() => setShowScriptConsole(true)}
          >
            <CodeOutlined />Script Console
          </button>
        }
      />

      <div className="sq-list-card">
        {/* Segmented tab bar + clean toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/[0.06] px-4 pt-2">
          <div role="tablist" aria-label="Task status tabs" className="flex items-center gap-1">
            {TABS.map((tab) => {
              const selected = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.key)}
                  className={[
                    'relative px-3 py-2.5 text-[13.5px] border-0 bg-transparent cursor-pointer transition-colors',
                    selected
                      ? 'text-squid-blue font-semibold'
                      : 'text-slate-500 hover:text-slate-900 font-medium',
                  ].join(' ')}
                >
                  {tab.label}
                  {selected ? (
                    <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-squid-blue" />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 pb-2">
            <Select
              value={taskState}
              onChange={setTaskState}
              options={TASK_STATE_OPTIONS}
              style={{ width: 170 }}
            />
            <button
              type="button"
              onClick={() => setShowAdvancedFilters((v) => !v)}
              className={`sq-btn sq-btn-sm ${showAdvancedFilters ? 'sq-btn-quiet' : 'sq-btn-neutral'}`}
            >
              <FilterOutlined />
              {showAdvancedFilters ? 'Hide filters' : 'Filters'}
            </button>
          </div>
        </div>

        {/* Clean collapsible filter drawer (no debug red border!) */}
        {showAdvancedFilters && (
          <div className="border-b border-slate-900/[0.06] bg-[#f8f9fb] px-5 py-4 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-5">
                <Checkbox
                  checked={awaitingManual}
                  onChange={(e) => setAwaitingManual(e.target.checked)}
                >
                  <span className="text-[13px] text-slate-700">Awaiting manual intervention</span>
                </Checkbox>
                <Checkbox
                  checked={includeSystem}
                  onChange={(e) => setIncludeSystem(e.target.checked)}
                >
                  <span className="text-[13px] text-slate-700">Include system tasks</span>
                </Checkbox>
                <Checkbox
                  checked={hasWarnings}
                  onChange={(e) => setHasWarnings(e.target.checked)}
                >
                  <span className="text-[13px] text-slate-700">Has warnings or errors</span>
                </Checkbox>
              </div>

              <div className="flex items-center gap-2">
                <Select
                  value={dateField}
                  onChange={setDateField}
                  allowClear
                  placeholder="Sort by date field"
                  style={{ width: 180 }}
                  options={[
                    { value: 'startTime', label: 'Start time' },
                    { value: 'completedTime', label: 'Completed time' },
                  ]}
                />
                <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={handleReset}>
                  Reset
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Calm empty state */}
        <EmptyState
          icon={<CheckCircleOutlined />}
          title="No server tasks to show"
          description="Deployments, target health checks and ad-hoc scripts will appear here as they run."
          action={
            <button
              type="button"
              className="sq-btn sq-btn-secondary"
              onClick={() => setShowScriptConsole(true)}
            >
              <CodeOutlined />Open Script Console
            </button>
          }
        />
      </div>

      {/* Script Console Modal */}
      <Modal
        title="Script Console"
        open={showScriptConsole}
        onCancel={() => setShowScriptConsole(false)}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="sq-btn sq-btn-neutral" onClick={() => setShowScriptConsole(false)}>
              Cancel
            </button>
            <button type="button" className="sq-btn sq-btn-primary" onClick={handleRunScript}>
              Run now
            </button>
          </div>
        }
        width={780}
        centered
        styles={{ body: { maxHeight: 'calc(100vh - 220px)', overflowY: 'auto' } }}
      >
        <div className="space-y-4">
          <p className="m-0 text-[13.5px] leading-relaxed text-slate-500">
            Run one-off scripts remotely on deployment targets or the Squid Server without creating a project deployment.
          </p>

          <Collapse
            defaultActiveKey={['targets', 'script']}
            ghost
            expandIconPosition="end"
            items={[
              {
                key: 'targets',
                label: <span className="font-semibold text-slate-900">Targets</span>,
                children: (
                  <div className="space-y-3">
                    <Radio.Group
                      value={targetType}
                      onChange={(e) => setTargetType(e.target.value)}
                      className="flex flex-col gap-2.5"
                    >
                      <Radio value="individual">
                        <span className="text-[13.5px] text-slate-700">Select individual deployment targets</span>
                      </Radio>
                      <Radio value="environments">
                        <span className="text-[13.5px] text-slate-700">Run on all targets matching environments and tags</span>
                      </Radio>
                      <Radio value="server">
                        <span className="text-[13.5px] text-slate-700">Run on the Squid Server</span>
                      </Radio>
                    </Radio.Group>

                    {targetType === 'individual' && (
                      <Select
                        mode="multiple"
                        placeholder="Choose deployment targets…"
                        value={selectedTargets}
                        onChange={setSelectedTargets}
                        className="w-full"
                        options={[
                          { value: 'target1', label: 'Target 1' },
                          { value: 'target2', label: 'Target 2' },
                        ]}
                      />
                    )}
                  </div>
                ),
              },
              {
                key: 'script',
                label: <span className="font-semibold text-slate-900">Script</span>,
                children: (
                  <div className="overflow-hidden rounded-[10px] border border-slate-900/[0.12]">
                    <div className="bg-[#f8f9fb] border-b border-slate-900/[0.08] px-3 py-2 flex items-center justify-between">
                      <Select
                        value={scriptLanguage}
                        onChange={setScriptLanguage}
                        options={SCRIPT_LANGUAGES}
                        style={{ width: 136 }}
                        size="small"
                      />
                      <button
                        type="button"
                        className="sq-btn sq-btn-quiet sq-btn-sm"
                        disabled={!scriptBody}
                        onClick={() => void handleCopyToClipboard()}
                      >
                        <CopyOutlined />Copy
                      </button>
                    </div>
                    <TextArea
                      value={scriptBody}
                      onChange={(e) => setScriptBody(e.target.value)}
                      placeholder="Write your script here…"
                      rows={10}
                      variant="borderless"
                      className="font-mono text-[13px] bg-white p-3"
                      style={{ resize: 'vertical' }}
                    />
                  </div>
                ),
              },
            ]}
          />
        </div>
      </Modal>
    </PageContainer>
  );
};

export default Tasks;
