/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Info,
  Search,
  type LucideIcon,
} from 'lucide-react'
import {
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Response } from '@/components/ai-elements/response'
import { CopyButton } from '@/components/copy-button'
import { EmptyState } from '@/components/empty-state'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { AuditField, AuditViewModel, HeaderRow } from '../../../lib/audit'
import {
  compactLargePayloadForDisplay,
  countTextMatches,
  escapeVisibleThinkingTags,
  extractLineContextWindow,
  findTextMatchSnippets,
  formatByteCountDisplay,
  withStableKeys,
} from '../../../lib/audit-dialog-utils'
import { renderHighlightedJson, renderSearchHighlights } from './audit-helpers'
import {
  AuditAnnouncerContext,
  FIELD_TOOLTIP_KEYS,
  MAX_HIGHLIGHT_LENGTH,
  MAX_PARSED_MARKDOWN_CHARS,
  TRANSLATED_VALUES,
  type AuditDisplayField,
  type AuditSectionKey,
  type OtherSectionMatch,
} from './types'

export function AuditCopyButton(props: {
  value: string
  children?: ReactNode
  icon?: ReactNode
  className?: string
  variant?: 'ghost' | 'outline' | 'default' | 'secondary' | 'destructive'
  size?: 'default' | 'sm' | 'lg' | 'icon'
  tooltip?: string
  warningToastOnCopy?: string
  disabled?: boolean
  'aria-label'?: string
}) {
  const { t } = useTranslation()
  const announce = useContext(AuditAnnouncerContext)

  return (
    <CopyButton
      value={props.value}
      icon={props.icon}
      variant={props.variant ?? 'outline'}
      size={props.size ?? 'sm'}
      className={props.className}
      tooltip={props.tooltip}
      disabled={props.disabled}
      aria-label={props['aria-label']}
      onCopyResult={(success) => {
        if (success) {
          if (props.warningToastOnCopy) {
            toast.warning(props.warningToastOnCopy)
            announce(props.warningToastOnCopy)
          } else {
            announce(t('Copied to clipboard'))
          }
        } else {
          toast.error(t('Failed to copy to clipboard'))
          announce(t('Failed to copy to clipboard'))
        }
      }}
    >
      {props.children}
    </CopyButton>
  )
}

export function InlineCopyChip(props: {
  label: string
  copyValue: string
  ariaLabel: string
  searchQuery?: string
  className?: string
}) {
  const { t } = useTranslation()
  const announce = useContext(AuditAnnouncerContext)
  const { copiedText, copyToClipboard } = useCopyToClipboard({ notify: false })
  const isCopied = copiedText === props.copyValue

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type='button'
            className={cn(
              'border-border/80 bg-muted/40 text-foreground hover:bg-muted focus-visible:ring-ring inline-flex max-w-full min-w-0 items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none max-sm:min-h-11',
              props.className
            )}
            onClick={() => {
              void copyToClipboard(props.copyValue).then((success) => {
                if (!success) {
                  toast.error(t('Failed to copy to clipboard'))
                }
                announce(
                  success
                    ? t('Copied to clipboard')
                    : t('Failed to copy to clipboard')
                )
              })
            }}
            aria-label={isCopied ? t('Copied') : props.ariaLabel}
          />
        }
      >
        <span className='min-w-0 truncate'>
          {props.searchQuery
            ? renderSearchHighlights(props.label, props.searchQuery, 'chip')
            : props.label}
        </span>
        {isCopied ? (
          <Check
            className='size-3 shrink-0 text-emerald-700 dark:text-emerald-300'
            aria-hidden='true'
          />
        ) : (
          <Copy
            className='text-muted-foreground size-3 shrink-0'
            aria-hidden='true'
          />
        )}
      </TooltipTrigger>
      <TooltipContent>
        {isCopied ? t('Copied!') : props.ariaLabel}
      </TooltipContent>
    </Tooltip>
  )
}

const MARKDOWN_SYNTAX_REGEX =
  /(^|\n)\s*(?:#{1,6}\s|```|[-*+]\s|\d+\.\s|\|.+\||>\s)|(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\n]+\))/

export function AuditMarkdown(props: {
  children: string
  searchQuery?: string
  className?: string
}) {
  const { t } = useTranslation()
  const [preferRendered, setPreferRendered] = useState(false)
  const escaped = escapeVisibleThinkingTags(props.children)
  const isRawFallback = escaped.length > MAX_PARSED_MARKDOWN_CHARS
  const query = props.searchQuery?.trim() ?? ''
  useEffect(() => {
    setPreferRendered(false)
  }, [query])
  const hasHighlightMatch =
    Boolean(query) &&
    escaped.length <= MAX_HIGHLIGHT_LENGTH &&
    escaped.toLowerCase().includes(query.toLowerCase())
  const canToggleMarkdownView =
    !isRawFallback && MARKDOWN_SYNTAX_REGEX.test(props.children)

  if (hasHighlightMatch && (!preferRendered || isRawFallback)) {
    return (
      <div className='flex flex-col gap-2'>
        {canToggleMarkdownView && (
          <div className='bg-muted/40 border-border/60 text-muted-foreground flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1 text-xs'>
            <span>{t('Showing plain text to highlight search matches')}</span>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              className='h-6 px-2 text-xs max-sm:min-h-11'
              onClick={() => setPreferRendered(true)}
            >
              {t('Rendered view')}
            </Button>
          </div>
        )}
        <div
          dir='auto'
          className={cn(
            'text-sm leading-relaxed [overflow-wrap:anywhere] break-words whitespace-pre-wrap',
            props.className
          )}
        >
          {renderSearchHighlights(props.children, query, 'md')}
        </div>
      </div>
    )
  }

  return (
    <div dir='auto' className='flex flex-col gap-2'>
      {hasHighlightMatch && preferRendered && canToggleMarkdownView && (
        <div className='bg-muted/40 border-border/60 text-muted-foreground flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1 text-xs'>
          <span>{t('Showing rendered Markdown view')}</span>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='h-6 px-2 text-xs max-sm:min-h-11'
            onClick={() => setPreferRendered(false)}
          >
            {t('Highlight matches')}
          </Button>
        </div>
      )}
      <Response
        className={cn(
          'h-auto w-auto max-w-none text-sm leading-relaxed',
          '[&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
          '[overflow-wrap:anywhere] break-words',
          isRawFallback && 'whitespace-pre-wrap',
          props.className
        )}
      >
        {escaped}
      </Response>
    </div>
  )
}

export function InlineEmptyNote(props: { label?: string; action?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className='text-muted-foreground border-border/60 bg-muted/20 flex flex-col items-center gap-2.5 rounded-md border border-dashed px-3 py-5 text-center text-xs'>
      <span>{props.label ?? t('No content')}</span>
      {props.action}
    </div>
  )
}

export function SearchEmptyFallback(props: {
  searchQuery: string
  otherMatches?: OtherSectionMatch[]
  onSelectSection?: (section: AuditSectionKey) => void
  onClearSearch: () => void
}) {
  const { t } = useTranslation()
  const availableMatches = (props.otherMatches ?? []).filter(
    (entry) => entry.count > 0
  )

  return (
    <EmptyState
      icon={Search}
      className='min-h-48 py-8'
      title={t('No matching audit entries')}
      description={t('No items matched "{{query}}" in this section.', {
        query: props.searchQuery,
      })}
      action={
        <div className='flex flex-col items-center gap-2.5'>
          {availableMatches.length > 0 && props.onSelectSection && (
            <div className='flex flex-wrap items-center justify-center gap-1.5'>
              <span className='text-muted-foreground text-xs'>
                {t('Matches in other sections:')}
              </span>
              {availableMatches.map((entry) => (
                <Button
                  key={entry.key}
                  type='button'
                  variant='secondary'
                  size='sm'
                  className='h-7 gap-1 px-2 text-xs max-sm:min-h-11'
                  onClick={() => props.onSelectSection?.(entry.key)}
                >
                  <span>{t(entry.label)}</span>
                  <Badge
                    variant='outline'
                    className='h-4 px-1 font-mono text-xs tabular-nums'
                  >
                    {entry.count}
                  </Badge>
                </Button>
              ))}
            </div>
          )}
          <Button
            type='button'
            variant='outline'
            size='sm'
            className='max-sm:min-h-11'
            onClick={props.onClearSearch}
          >
            {t('Clear search')}
          </Button>
        </div>
      }
    />
  )
}

export function FieldLabelWithHelp(props: {
  labelKey: string
  translated?: boolean
  searchQuery?: string
}) {
  const { t } = useTranslation()
  const tooltipKey = FIELD_TOOLTIP_KEYS[props.labelKey]
  const labelText =
    props.translated === false ? props.labelKey : t(props.labelKey)
  const renderedLabel = props.searchQuery
    ? renderSearchHighlights(labelText, props.searchQuery, 'label')
    : labelText

  if (!tooltipKey) {
    return <span>{renderedLabel}</span>
  }

  return (
    <span className='inline-flex items-center gap-1'>
      <span>{renderedLabel}</span>
      <Popover>
        <PopoverTrigger
          render={
            <button
              type='button'
              className='text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-5 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:outline-none max-sm:size-11'
              aria-label={t('Explain {{field}}', { field: labelText })}
            />
          }
        >
          <Info className='size-3.5' aria-hidden='true' />
        </PopoverTrigger>
        <PopoverContent className='max-w-xs p-3 text-xs leading-relaxed'>
          {t(tooltipKey)}
        </PopoverContent>
      </Popover>
    </span>
  )
}

export function SectionTitle(props: {
  title: string
  titleKey?: string
  headingId?: string
  description?: string
  icon?: LucideIcon
  count?: number
  badgeLabel?: string
  action?: ReactNode
}) {
  const Icon = props.icon
  return (
    <div className='flex min-w-0 flex-wrap items-start justify-between gap-2'>
      <div className='flex min-w-0 items-start gap-2'>
        {Icon && (
          <Icon
            className='text-muted-foreground mt-0.5 size-4 shrink-0'
            aria-hidden='true'
          />
        )}
        <div className='min-w-0'>
          <div className='flex min-w-0 flex-wrap items-center gap-2'>
            <h3
              id={props.headingId}
              className='truncate text-sm font-semibold tracking-tight'
            >
              {props.titleKey ? (
                <FieldLabelWithHelp labelKey={props.titleKey} />
              ) : (
                props.title
              )}
            </h3>
            {typeof props.count === 'number' && (
              <Badge
                variant='secondary'
                className='h-5 shrink-0 px-1.5 font-mono text-xs tabular-nums'
              >
                {props.count}
              </Badge>
            )}
            {props.badgeLabel && (
              <Badge
                variant='outline'
                className='h-5 shrink-0 px-1.5 font-mono text-xs tabular-nums'
              >
                {props.badgeLabel}
              </Badge>
            )}
          </div>
          {props.description && (
            <p className='text-muted-foreground mt-0.5 text-xs'>
              {props.description}
            </p>
          )}
        </div>
      </div>
      {props.action}
    </div>
  )
}

function formatFieldDisplayValue(
  row: AuditDisplayField,
  view: AuditViewModel,
  intlLocale: string | undefined,
  t: (key: string) => string
): string {
  if (row.name === 'Request Bytes' && view.payload.request?.bytes != null) {
    return formatByteCountDisplay(view.payload.request.bytes, intlLocale)
  }
  if (row.name === 'Response Bytes' && view.payload.response?.bytes != null) {
    return formatByteCountDisplay(view.payload.response.bytes, intlLocale)
  }
  if (
    (row.name === 'Messages' ||
      row.name === 'Tools' ||
      row.name === 'Tool Calls' ||
      row.name === 'SSE Events' ||
      row.name === 'Event Count' ||
      row.name === 'JSON Events') &&
    /^\d+$/.test(row.value)
  ) {
    return formatNumber(Number(row.value), intlLocale)
  }
  if (TRANSLATED_VALUES.has(row.value)) {
    return t(row.value)
  }
  return row.value
}

export function FieldGrid(props: {
  rows: AuditDisplayField[]
  view: AuditViewModel
  searchQuery?: string
}) {
  const { t, i18n } = useTranslation()
  const intlLocale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  if (props.rows.length === 0) {
    return <InlineEmptyNote label={t('No parsed fields')} />
  }

  const keyedRows = withStableKeys(
    props.rows,
    (row) => `${row.name}:${row.value.slice(0, 32)}`
  )

  return (
    <dl className='grid gap-2 sm:grid-cols-2 lg:grid-cols-3'>
      {keyedRows.map(({ key, item: row }) => {
        const displayValue = formatFieldDisplayValue(
          row,
          props.view,
          intlLocale,
          t
        )
        let valueNode: ReactNode = displayValue
        if (row.copyable) {
          valueNode = (
            <InlineCopyChip
              label={displayValue}
              copyValue={row.value}
              ariaLabel={row.copyAriaLabel ?? t('Copy')}
              searchQuery={props.searchQuery}
            />
          )
        } else if (props.searchQuery) {
          valueNode = renderSearchHighlights(
            displayValue,
            props.searchQuery,
            `field-${key}`
          )
        }
        return (
          <div
            key={key}
            className='border-border/70 bg-card min-w-0 rounded-md border px-3 py-2'
          >
            <dt className='text-muted-foreground text-xs font-medium'>
              <FieldLabelWithHelp
                labelKey={row.name}
                searchQuery={props.searchQuery}
              />
            </dt>
            <dd className='mt-1 min-w-0 font-mono text-xs break-all tabular-nums'>
              {valueNode}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

export function KeyValueList(props: {
  rows: AuditField[]
  translateName?: boolean
  searchQuery?: string
}) {
  const { t } = useTranslation()
  if (props.rows.length === 0) {
    return <InlineEmptyNote label={t('No parsed fields')} />
  }
  const keyedRows = withStableKeys(
    props.rows,
    (row) => `${row.name}:${row.value.slice(0, 32)}`
  )
  return (
    <dl className='border-border/70 overflow-hidden rounded-md border'>
      {keyedRows.map(({ key, item: row, order }) => {
        let nameNode: ReactNode = row.name
        if (props.translateName) {
          nameNode = (
            <FieldLabelWithHelp
              labelKey={row.name}
              searchQuery={props.searchQuery}
            />
          )
        } else if (props.searchQuery) {
          nameNode = renderSearchHighlights(
            row.name,
            props.searchQuery,
            `kv-k-${key}`
          )
        }
        return (
          <div
            key={key}
            className={cn(
              'grid min-w-0 grid-cols-1 text-xs sm:grid-cols-[minmax(8rem,13rem)_minmax(0,1fr)]',
              order > 0 && 'border-border/70 border-t'
            )}
          >
            <dt className='bg-muted/40 min-w-0 px-3 py-2 font-medium break-words'>
              {nameNode}
            </dt>
            <dd className='min-w-0 px-3 py-2 font-mono break-all tabular-nums'>
              {props.searchQuery
                ? renderSearchHighlights(
                    row.value,
                    props.searchQuery,
                    `kv-v-${key}`
                  )
                : row.value}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

export function HeaderTable(props: {
  rows: HeaderRow[]
  searchQuery?: string
}) {
  if (props.rows.length === 0) return <InlineEmptyNote />
  const keyedRows = withStableKeys(
    props.rows,
    (row) => `${row.name}:${row.value.slice(0, 32)}`
  )
  return (
    <dl className='border-border/70 overflow-hidden rounded-md border'>
      {keyedRows.map(({ key, item: row, order }) => (
        <div
          key={key}
          className={cn(
            'grid min-w-0 grid-cols-1 text-xs sm:grid-cols-[minmax(8rem,13rem)_minmax(0,1fr)]',
            order > 0 && 'border-border/70 border-t'
          )}
        >
          <dt className='bg-muted/40 min-w-0 px-3 py-2 font-medium break-words'>
            {props.searchQuery
              ? renderSearchHighlights(
                  row.name,
                  props.searchQuery,
                  `hdr-k-${key}`
                )
              : row.name}
          </dt>
          <dd className='min-w-0 px-3 py-2 font-mono break-all'>
            {props.searchQuery
              ? renderSearchHighlights(
                  row.value,
                  props.searchQuery,
                  `hdr-v-${key}`
                )
              : row.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function CodePayloadBlock(props: {
  value: string
  searchQuery?: string
  ariaLabel?: string
  className?: string
  defaultMaxHeightClassName?: string
}) {
  const { t, i18n } = useTranslation()
  const intlLocale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const [showFullBase64, setShowFullBase64] = useState(false)
  const [expandedHeight, setExpandedHeight] = useState(false)
  const [activeMatchIndex, setActiveMatchIndex] = useState(0)
  const preRef = useRef<HTMLPreElement | null>(null)

  const compacted = useMemo(
    () => compactLargePayloadForDisplay(props.value, intlLocale),
    [props.value, intlLocale]
  )
  const hasCompactedBase64 = compacted.compactedCount > 0
  const displayedText = showFullBase64 ? props.value : compacted.text
  const trimmedQuery = props.searchQuery?.trim() ?? ''
  const visibleMatchCount = useMemo(
    () => (trimmedQuery ? countTextMatches(displayedText, trimmedQuery) : 0),
    [displayedText, trimmedQuery]
  )
  const hiddenBase64MatchCount = useMemo(() => {
    if (!hasCompactedBase64 || showFullBase64 || !trimmedQuery) return 0
    const fullCount = countTextMatches(props.value, trimmedQuery)
    return Math.max(0, fullCount - visibleMatchCount)
  }, [
    hasCompactedBase64,
    props.value,
    showFullBase64,
    trimmedQuery,
    visibleMatchCount,
  ])
  const highlightSkippedForSize =
    Boolean(trimmedQuery) && displayedText.length > MAX_HIGHLIGHT_LENGTH
  const largeMatchSnippets = useMemo(
    () =>
      highlightSkippedForSize
        ? findTextMatchSnippets(displayedText, trimmedQuery, 25)
        : [],
    [displayedText, highlightSkippedForSize, trimmedQuery]
  )
  const highlightedContent = useMemo(
    () => renderHighlightedJson(displayedText, trimmedQuery),
    [displayedText, trimmedQuery]
  )
  const isLong =
    displayedText.length > 1800 || displayedText.split('\n').length > 26

  const navigableMatchTotal = highlightSkippedForSize
    ? largeMatchSnippets.length
    : visibleMatchCount
  const clampedMatchIndex =
    navigableMatchTotal > 0 ? activeMatchIndex % navigableMatchTotal : 0
  const activeSnippet = highlightSkippedForSize
    ? largeMatchSnippets[clampedMatchIndex]
    : undefined
  const activeContextWindow = useMemo(
    () =>
      activeSnippet
        ? extractLineContextWindow(
            displayedText,
            activeSnippet.lineNumber,
            activeSnippet.offset,
            2,
            220
          )
        : undefined,
    [activeSnippet, displayedText]
  )

  useEffect(() => {
    setActiveMatchIndex(0)
  }, [trimmedQuery, showFullBase64, props.value])

  // Visually distinguish the active <mark> when stepping through matches (< 60 KB) (F11)
  useEffect(() => {
    const pre = preRef.current
    if (!pre || highlightSkippedForSize || !trimmedQuery) return
    const marks = pre.querySelectorAll<HTMLElement>('mark')
    for (const [index, mark] of marks.entries()) {
      if (index === clampedMatchIndex) {
        mark.dataset.auditActiveMatch = 'true'
        mark.className =
          'text-foreground rounded-xs bg-amber-300 ring-1 ring-amber-700/60 px-0.5 dark:bg-amber-500/70 dark:ring-amber-300/70'
      } else {
        delete mark.dataset.auditActiveMatch
        mark.className =
          'text-foreground rounded-xs bg-amber-200/80 px-0.5 dark:bg-amber-500/35'
      }
    }
  }, [
    clampedMatchIndex,
    highlightSkippedForSize,
    highlightedContent,
    trimmedQuery,
  ])

  function scrollToMatchIndex(nextIndex: number) {
    if (navigableMatchTotal <= 0) return
    const wrapped =
      ((nextIndex % navigableMatchTotal) + navigableMatchTotal) %
      navigableMatchTotal
    setActiveMatchIndex(wrapped)

    const pre = preRef.current
    if (!pre) return
    if (!highlightSkippedForSize) {
      const marks = pre.querySelectorAll<HTMLElement>('mark')
      marks[wrapped]?.scrollIntoView?.({ block: 'nearest' })
      return
    }
    const targetSnippet = largeMatchSnippets[wrapped]
    if (!targetSnippet || displayedText.length === 0) return
    const totalLines = activeContextWindow?.totalLines ?? 1
    const ratio =
      totalLines > 1
        ? (targetSnippet.lineNumber - 1) / (totalLines - 1)
        : targetSnippet.offset / displayedText.length
    pre.scrollTop = Math.max(
      0,
      Math.floor(ratio * Math.max(0, pre.scrollHeight - pre.clientHeight))
    )
  }

  return (
    <div className='flex min-w-0 flex-col gap-1.5'>
      {hasCompactedBase64 && (
        <div className='bg-muted/50 border-border/60 flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs'>
          <span className='text-muted-foreground inline-flex items-center gap-1.5'>
            <Info className='size-3.5 shrink-0' aria-hidden='true' />
            {hiddenBase64MatchCount > 0
              ? t(
                  '{{count}} search matches are inside collapsed Base64 data. Click Show full to inspect.',
                  { count: hiddenBase64MatchCount }
                )
              : t('Base64 collapsed for display · Copy includes full payload')}
          </span>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='h-7 px-2 text-xs max-sm:min-h-11'
            onClick={() => setShowFullBase64((prev) => !prev)}
          >
            {showFullBase64 ? t('Collapse Base64') : t('Show full')}
          </Button>
        </div>
      )}
      {navigableMatchTotal > 0 && (
        <div className='bg-muted/40 border-border/60 flex flex-col gap-1.5 rounded-md border px-2.5 py-1.5 text-xs'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <span className='text-muted-foreground inline-flex items-center gap-1.5'>
              <Search className='size-3.5 shrink-0' aria-hidden='true' />
              {highlightSkippedForSize
                ? t(
                    'Inline highlighting is disabled for payloads over 60 KB. Showing match previews.'
                  )
                : t('Match {{current}} of {{total}}', {
                    current: clampedMatchIndex + 1,
                    total: navigableMatchTotal,
                  })}
            </span>
            <div className='flex items-center gap-1'>
              <span className='text-muted-foreground font-mono text-xs tabular-nums'>
                {`${clampedMatchIndex + 1}/${navigableMatchTotal}${highlightSkippedForSize && visibleMatchCount > largeMatchSnippets.length ? '+' : ''}`}
              </span>
              <Button
                type='button'
                variant='outline'
                size='icon'
                className='size-6 max-sm:size-11'
                aria-label={t('Previous match')}
                onClick={() => scrollToMatchIndex(clampedMatchIndex - 1)}
              >
                <ChevronUp className='size-3.5' aria-hidden='true' />
              </Button>
              <Button
                type='button'
                variant='outline'
                size='icon'
                className='size-6 max-sm:size-11'
                aria-label={t('Next match')}
                onClick={() => scrollToMatchIndex(clampedMatchIndex + 1)}
              >
                <ChevronDown className='size-3.5' aria-hidden='true' />
              </Button>
            </div>
          </div>
          {activeSnippet && activeContextWindow && (
            <button
              type='button'
              onClick={() => scrollToMatchIndex(clampedMatchIndex)}
              className='bg-background/80 border-border/60 hover:bg-muted focus-visible:ring-ring flex min-w-0 flex-col gap-0.5 rounded border px-2 py-1.5 text-left font-mono text-xs focus-visible:ring-2 focus-visible:outline-none max-sm:min-h-11'
            >
              {activeContextWindow.lines.map((line) => (
                <div
                  key={line.lineNumber}
                  className={cn(
                    'flex min-w-0 items-start gap-2 rounded-xs px-1 py-0.5',
                    line.isTarget
                      ? 'bg-amber-500/10 text-foreground'
                      : 'text-muted-foreground'
                  )}
                >
                  <Badge
                    variant={line.isTarget ? 'secondary' : 'outline'}
                    className='mt-0.5 h-4 shrink-0 px-1 font-mono text-[11px] tabular-nums'
                  >
                    L{line.lineNumber}
                  </Badge>
                  <span className='min-w-0 flex-1 break-all whitespace-pre-wrap'>
                    {renderSearchHighlights(
                      line.text,
                      trimmedQuery,
                      `snip-${clampedMatchIndex}-${line.lineNumber}`
                    )}
                  </span>
                </div>
              ))}
            </button>
          )}
        </div>
      )}
      {highlightSkippedForSize && navigableMatchTotal === 0 && (
        <div className='bg-muted/40 border-border/60 text-muted-foreground flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs'>
          <Info className='size-3.5 shrink-0' aria-hidden='true' />
          <span>
            {t('Inline highlighting is disabled for payloads over 60 KB.')}
          </span>
        </div>
      )}
      <pre
        ref={preRef}
        tabIndex={0}
        aria-label={props.ariaLabel ?? t('Code payload')}
        className={cn(
          'bg-muted/40 border-border/70 text-foreground focus-visible:ring-ring/50 max-w-full min-w-0 overflow-auto rounded-md border p-3 font-mono text-xs leading-relaxed [overflow-wrap:anywhere] break-words whitespace-pre-wrap focus-visible:ring-2 focus-visible:outline-none',
          !expandedHeight &&
            (props.defaultMaxHeightClassName ?? 'max-h-[42vh]'),
          props.className
        )}
      >
        {highlightedContent}
      </pre>
      {isLong && (
        <div className='flex justify-end'>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='h-7 px-2 text-xs max-sm:min-h-11'
            onClick={() => setExpandedHeight((prev) => !prev)}
          >
            {expandedHeight ? t('Collapse view') : t('Expand full height')}
          </Button>
        </div>
      )}
    </div>
  )
}

export function RawEventDebugBlock(props: {
  title: string
  value: string
  searchQuery?: string
  autoExpandOnMatch?: boolean
}) {
  const { t } = useTranslation()
  const [manualOpen, setManualOpen] = useState<boolean | null>(null)

  const trimmedQuery = props.searchQuery?.trim() ?? ''
  useEffect(() => {
    setManualOpen(null)
  }, [trimmedQuery])
  const matchCount = useMemo(
    () => (trimmedQuery ? countTextMatches(props.value, trimmedQuery) : 0),
    [props.value, trimmedQuery]
  )
  const shouldAutoOpen = Boolean(props.autoExpandOnMatch && matchCount > 0)
  const open = manualOpen ?? shouldAutoOpen

  if (!props.value) return null

  const translatedTitle = t(props.title)

  return (
    <Collapsible
      open={open}
      onOpenChange={(nextOpen) => setManualOpen(nextOpen)}
      className='border-border/70 bg-muted/20 overflow-hidden rounded-md border'
    >
      <div className='flex min-w-0 items-center justify-between gap-2 px-3 py-1.5'>
        <CollapsibleTrigger
          render={
            <button
              type='button'
              className='text-muted-foreground hover:text-foreground focus-visible:ring-ring flex min-w-0 flex-1 items-center gap-1.5 rounded-sm py-0.5 text-left text-xs font-medium focus-visible:ring-2 focus-visible:outline-none max-sm:min-h-11'
            />
          }
        >
          <ChevronRight
            className={cn(
              'size-3.5 shrink-0 transition-transform',
              open && 'rotate-90'
            )}
            aria-hidden='true'
          />
          <span className='truncate'>{translatedTitle}</span>
          {matchCount > 0 && (
            <Badge
              variant='secondary'
              className='h-4 shrink-0 px-1.5 font-mono text-[11px] tabular-nums'
            >
              {t('{{count}} matches', { count: matchCount })}
            </Badge>
          )}
        </CollapsibleTrigger>
        <AuditCopyButton
          value={props.value}
          className='h-7 px-2 text-xs max-sm:min-h-11'
          tooltip={t('Copy Raw')}
        >
          {t('Copy Raw')}
        </AuditCopyButton>
      </div>
      <CollapsibleContent className='border-border/60 border-t p-2.5'>
        <CodePayloadBlock
          value={props.value}
          searchQuery={props.searchQuery}
          ariaLabel={translatedTitle}
          defaultMaxHeightClassName='max-h-56'
        />
      </CollapsibleContent>
    </Collapsible>
  )
}

export function AuditWarningsBanner(props: { warnings: string[] }) {
  const { t } = useTranslation()
  const [mobileExpanded, setMobileExpanded] = useState(false)
  if (props.warnings.length === 0) return null

  return (
    <div className='border-border/70 border-b px-3 py-1.5 sm:px-6 sm:py-2'>
      <Alert className='text-foreground border-amber-500/40 bg-amber-500/10 py-1.5 sm:py-2 *:[svg]:text-amber-700 dark:*:[svg]:text-amber-300'>
        <AlertTriangle className='size-4' aria-hidden='true' />
        <div className='flex min-w-0 items-center justify-between gap-2'>
          <AlertTitle className='flex min-w-0 items-center gap-1.5 text-xs font-semibold'>
            <span className='truncate'>{t('Audit capture warnings')}</span>
            <Badge
              variant='outline'
              className='bg-background/85 text-foreground h-4 px-1 font-mono text-[11px] tabular-nums sm:hidden'
            >
              {props.warnings.length}
            </Badge>
          </AlertTitle>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            aria-expanded={mobileExpanded}
            className='h-7 shrink-0 px-2 text-xs max-sm:min-h-11 sm:hidden'
            onClick={() => setMobileExpanded((prev) => !prev)}
          >
            {mobileExpanded ? t('Collapse') : t('Expand')}
          </Button>
        </div>
        <AlertDescription
          className={cn(
            'text-foreground/85 mt-1 flex-wrap items-center gap-1.5 text-xs',
            mobileExpanded ? 'flex' : 'hidden sm:flex'
          )}
        >
          {props.warnings.map((warning) => (
            <Badge
              key={warning}
              variant='outline'
              className='bg-background/85 text-foreground border-amber-600/35 text-xs font-normal'
            >
              {t(warning)}
            </Badge>
          ))}
        </AlertDescription>
      </Alert>
    </div>
  )
}

export function AuditLoadingSkeleton() {
  const { t } = useTranslation()
  return (
    <div
      role='status'
      aria-live='polite'
      aria-busy='true'
      className='grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden lg:grid-cols-[16rem_minmax(0,1fr)] lg:grid-rows-1'
    >
      <span className='sr-only'>{t('Loading...')}</span>
      <div className='border-border/70 flex flex-col gap-2.5 border-b p-4 lg:border-r lg:border-b-0'>
        <Skeleton className='h-8 w-full' />
        <Skeleton className='h-9 w-full' />
        <Skeleton className='h-9 w-full' />
        <Skeleton className='h-9 w-full' />
        <Skeleton className='h-9 w-full' />
      </div>
      <div className='flex flex-col gap-4 p-4 sm:p-6'>
        <Skeleton className='h-5 w-44' />
        <Skeleton className='h-28 w-full rounded-md' />
        <Skeleton className='h-40 w-full rounded-md' />
        <Skeleton className='h-32 w-full rounded-md' />
      </div>
    </div>
  )
}
