'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { suggestLeadFind } from '@/actions/callIntel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

/** A field with Google-style suggestions as you type, plus a few one-tap chips. */
export function SuggestField(props: {
  id: string
  label: string
  hint: string
  placeholder: string
  value: string
  mode: 'location' | 'niche'
  icon: ReactNode
  onChange: (value: string) => void
  seedChips: string[]
  labelClassName?: string
}) {
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [source, setSource] = useState<'curated' | 'serper' | 'mixed'>('curated')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reqId = useRef(0)

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current)
    }
  }, [])

  function loadSuggestions(query: string) {
    const id = ++reqId.current
    setLoading(true)
    void suggestLeadFind({ mode: props.mode, query }).then((res) => {
      if (id !== reqId.current) return
      setLoading(false)
      if (res.ok && res.data) {
        setSuggestions(res.data.suggestions)
        setSource(res.data.source)
      } else {
        setSuggestions(
          props.seedChips.filter((c) =>
            query.trim()
              ? c.toLowerCase().includes(query.trim().toLowerCase())
              : true,
          ).slice(0, 8),
        )
        setSource('curated')
      }
    })
  }

  function scheduleSuggest(query: string) {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => loadSuggestions(query), 280)
  }

  function pick(value: string) {
    props.onChange(value)
    setOpen(false)
  }

  const chips =
    props.value.trim().length === 0
      ? props.seedChips.slice(0, 6)
      : suggestions.slice(0, 6)

  return (
    <div className="grid gap-2">
      <div className="flex items-end justify-between gap-2">
        <Label htmlFor={props.id} className={props.labelClassName}>
          {props.label}
        </Label>
        <span className="text-[11px] text-muted-foreground">{props.hint}</span>
      </div>
      <div className="relative">
        <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
          {props.icon}
        </div>
        <Input
          id={props.id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder={props.placeholder}
          value={props.value}
          className="pl-9 pr-9"
          onFocus={() => {
            setOpen(true)
            loadSuggestions(props.value)
          }}
          onBlur={() => {
            blurTimerRef.current = setTimeout(() => setOpen(false), 150)
          }}
          onChange={(e) => {
            props.onChange(e.target.value)
            setOpen(true)
            scheduleSuggest(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false)
            if (e.key === 'ArrowDown' && suggestions[0]) {
              e.preventDefault()
              setOpen(true)
            }
            if (e.key === 'Enter' && open && suggestions[0]) {
              e.preventDefault()
              pick(suggestions[0])
            }
          }}
        />
        {loading ? (
          <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
        ) : null}

        {open && (suggestions.length > 0 || loading) ? (
          <ul
            id={listId}
            role="listbox"
            className="absolute z-50 mt-1 max-h-52 w-full overflow-auto rounded-md border bg-popover p-1 text-sm shadow-md"
          >
            {suggestions.length === 0 && loading ? (
              <li className="px-2 py-2 text-muted-foreground">Searching…</li>
            ) : null}
            {suggestions.map((item) => (
              <li key={item} role="option" aria-selected={props.value.trim().toLowerCase() === item.toLowerCase()}>
                <button
                  type="button"
                  className="flex w-full items-center rounded-sm px-2 py-1.5 text-left hover:bg-accent hover:text-accent-foreground"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(item)}
                >
                  {item}
                </button>
              </li>
            ))}
            {source !== 'curated' ? (
              <li className="border-t px-2 py-1.5 text-[10px] text-muted-foreground">
                Powered by Google suggestions via Serper
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {chips.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => pick(chip)}
            className={cn(
              'rounded-full border px-2.5 py-0.5 text-[11px] transition-colors',
              props.value.trim().toLowerCase() === chip.toLowerCase()
                ? 'border-foreground/40 bg-foreground/5'
                : 'border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground',
            )}
          >
            {chip}
          </button>
        ))}
      </div>
    </div>
  )
}
