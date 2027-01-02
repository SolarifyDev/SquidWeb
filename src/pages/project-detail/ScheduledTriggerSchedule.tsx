import type { ReactNode } from 'react'
import { Checkbox, Form, Input, InputNumber, Radio, Select, type FormInstance } from 'antd'
import { localTimePattern, weekdays, type ScheduledFormValues } from './scheduledTrigger'

const timeRules = [{ required: true }, { pattern: localTimePattern, message: 'Enter a local time in HH:mm or HH:mm:ss format.' }]
const stringOptions = (values: string[]) => values.map((value) => ({ value, label: value }))
const dates = [...Array.from({ length: 31 }, (_, i) => String(i + 1)), 'Last']

export default function ScheduledTriggerSchedule({ form, timeZoneField }: { form: FormInstance<ScheduledFormValues>; timeZoneField: ReactNode }) {
  const type = Form.useWatch('type', form)
  const interval = Form.useWatch('interval', form)
  const on = Form.useWatch('on', form)
  return (
    <>
      <Form.Item label="Schedule type" name="type" rules={[{ required: true }]}>
        <Radio.Group aria-label="Schedule type" className="!flex flex-col items-start gap-2">
          <Radio value="Daily">Daily</Radio>
          <Radio value="DaysPerMonth">Days per month</Radio>
          <Radio value="CronExpression">Cron expression</Radio>
        </Radio.Group>
      </Form.Item>
      {type === 'Daily' && (
        <Form.Item label="Days of the week" name="daysOfWeek" rules={[{ required: true, type: 'array', min: 1, message: 'Select at least one weekday.' }]}>
          <Checkbox.Group aria-label="Days of the week" options={weekdays} className="!grid grid-cols-2 gap-y-2 sm:grid-cols-4" />
        </Form.Item>
      )}
      {timeZoneField}
      {type === 'Daily' && (
        <>
          <Form.Item label="Interval" name="interval" rules={[{ required: true }]}>
            <Radio.Group aria-label="Interval" options={stringOptions(['Once', 'Hours', 'Minutes'])} />
          </Form.Item>
          {(interval === 'Hours' || interval === 'Minutes') && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Form.Item label={`Every (${interval.toLowerCase()})`} name="every" rules={[{ type: 'integer', min: 1, message: 'Enter a positive whole number.' }]}>
                <InputNumber min={1} placeholder="1" className="w-full" />
              </Form.Item>
              <Form.Item label="Run after" name="runAfter" rules={timeRules}><Input placeholder="08:30" /></Form.Item>
              <Form.Item label="Run until" name="runUntil" dependencies={['runAfter']} rules={[
                ...timeRules,
                ({ getFieldValue }) => ({
                  validator(_, value: string) {
                    const start = getFieldValue('runAfter')
                    if (localTimePattern.test(start) && localTimePattern.test(value)
                      && value.padEnd(8, ':00') < start.padEnd(8, ':00')) {
                      return Promise.reject(new Error('The end of the window must be at or after its start.'))
                    }
                    return Promise.resolve()
                  },
                }),
              ]}>
                <Input placeholder="17:00" />
              </Form.Item>
            </div>
          )}
        </>
      )}
      {type === 'DaysPerMonth' && (
        <>
          <Form.Item label="Run on" name="on" rules={[{ required: true }]}>
            <Radio.Group aria-label="Run on" options={[{ value: 'SpecificDate', label: 'Day of the month' }, { value: 'SpecificDayOfWeek', label: 'Ordinal weekday' }]} />
          </Form.Item>
          {on === 'SpecificDate' && (
            <Form.Item label="Day of the month" name="date" rules={[{ required: true }]}>
              <Select options={stringOptions(dates)} />
            </Form.Item>
          )}
          {on === 'SpecificDayOfWeek' && (
            <>
              <Form.Item label="Occurrence" name="dayOfWeekOrdinal" rules={[{ required: true }]}>
                <Select options={stringOptions(['First', 'Second', 'Third', 'Fourth', 'Last'])} />
              </Form.Item>
              <Form.Item label="Weekday" name="dayOfWeek" rules={[{ required: true }]}>
                <Select options={stringOptions(weekdays)} />
              </Form.Item>
            </>
          )}
        </>
      )}
      {(type === 'DaysPerMonth' || (type === 'Daily' && interval === 'Once')) && (
        <Form.Item label="Start time" name="startTime" rules={timeRules}><Input aria-label="Start time" className="!max-w-40" placeholder="09:00" /></Form.Item>
      )}
      {type === 'CronExpression' && (
        <Form.Item label="Cron expression" name="expression" extra="Seconds, minutes, hours, day, month, weekday and optional year."
          rules={[{ required: true }, { pattern: /^\s*\S+(?:\s+\S+){5,6}\s*$/, message: 'Enter six cron fields, with an optional seventh field for the year.' }]}>
          <Input aria-label="Cron expression" placeholder="30 0 9 * * MON-FRI" />
        </Form.Item>
      )}
    </>
  )
}
