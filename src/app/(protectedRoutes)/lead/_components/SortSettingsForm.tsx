'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { SortSettings } from '@/lib/leads/approach'
import { cn } from '@/lib/utils'

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

/** Sort's settings: working hours, minutes per lead, leads per day and days. Calendar and Automation share it. */
export function SortSettingsForm({
  value,
  onChange,
  title = true,
}: {
  value: SortSettings
  onChange: (next: SortSettings) => void
  title?: boolean
}) {
  const hours = Array.from({ length: 13 }, (_, index) => 8 + index)
  const selectClass = 'border-input bg-background h-8 rounded-md border px-2 text-sm'
  return (
    <div className="flex flex-col gap-3 text-sm">
      {title ? (
        <div>
          <p className="font-medium">Sort</p>
          <p className="text-muted-foreground text-xs">Books ready leads into your free time, high priority first.</p>
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <Label className="w-20 shrink-0 text-xs">Hours</Label>
        <select
          aria-label="From"
          className={selectClass}
          value={value.startHour}
          onChange={(e) => onChange({ ...value, startHour: Number(e.target.value) })}
        >
          {hours.slice(0, -1).map((hour) => (
            <option key={hour} value={hour}>{`${String(hour).padStart(2, '0')}:00`}</option>
          ))}
        </select>
        <span className="text-muted-foreground text-xs">to</span>
        <select
          aria-label="To"
          className={selectClass}
          value={value.endHour}
          onChange={(e) => onChange({ ...value, endHour: Number(e.target.value) })}
        >
          {hours
            .filter((hour) => hour > value.startHour)
            .map((hour) => (
              <option key={hour} value={hour}>{`${String(hour).padStart(2, '0')}:00`}</option>
            ))}
        </select>
      </div>
      <div className="flex items-center gap-2">
        <Label className="w-20 shrink-0 text-xs">Each lead</Label>
        <select
          aria-label="Minutes per lead"
          className={selectClass}
          value={value.minutes}
          onChange={(e) => onChange({ ...value, minutes: Number(e.target.value) })}
        >
          {[10, 15, 20, 30, 45, 60].map((minutes) => (
            <option key={minutes} value={minutes}>{`${minutes} min`}</option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-2">
        <Label className="w-20 shrink-0 text-xs">Per day</Label>
        <Input
          type="number"
          min={1}
          max={30}
          className="h-8 w-20"
          value={value.perDay}
          onChange={(e) => onChange({ ...value, perDay: Number(e.target.value) || 1 })}
        />
      </div>
      <div className="flex items-center gap-2">
        <Label className="w-20 shrink-0 text-xs">Days</Label>
        <div className="flex gap-1">
          {WEEKDAY_LETTERS.map((letter, day) => {
            const on = value.days.includes(day)
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                aria-label={new Date(2026, 0, 4 + day).toLocaleDateString(undefined, { weekday: 'long' })}
                onClick={() =>
                  onChange({
                    ...value,
                    days: on ? value.days.filter((item) => item !== day) : [...value.days, day],
                  })
                }
                className={cn(
                  'size-7 rounded-full border text-xs transition-colors',
                  on ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted/50',
                )}
              >
                {letter}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
