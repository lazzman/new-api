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
import { Brain } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

import type {
  AuditContentPart,
  AuditConversationItem,
  AuditToolCall,
  AuditToolDefinition,
} from '../../../lib/audit'
import {
  conversationTargetId,
  extractConversationCopyText,
  extractToolConfigRows,
  extractToolParameterRows,
  parseToolDefinition,
  removeInlineImageNoise,
  withStableKeys,
  type ToolParameterRow,
} from '../../../lib/audit-dialog-utils'
import {
  detectImagePreviews,
  normalizeMarkdownPreviewContent,
  parseStructuredPreview,
} from '../../../lib/audit-preview'
import {
  buildImagePartPreviewItem,
  contentPartStructuredTitle,
  isPlainTextPartType,
  renderSearchHighlights,
} from './audit-helpers'
import { AuditImageCard, InlineImageGrid } from './audit-media'
import {
  AuditCopyButton,
  AuditMarkdown,
  CodePayloadBlock,
  InlineCopyChip,
  InlineEmptyNote,
  KeyValueList,
  RawEventDebugBlock,
  SectionTitle,
} from './audit-primitives'
import {
  LONG_MESSAGE_CHAR_THRESHOLD,
  LONG_MESSAGE_LINE_THRESHOLD,
  REASONING_CHAR_THRESHOLD,
  REASONING_LINE_THRESHOLD,
  conversationToolTargetId,
  getRoleStyle,
  type PreviewOpenHandler,
} from './types'

export function RenderedMarkdownContent(props: {
  value: string
  searchQuery?: string
  onPreviewOpen?: PreviewOpenHandler
  className?: string
}) {
  const images = useMemo(() => detectImagePreviews(props.value), [props.value])
  const markdownValue = useMemo(
    () => removeInlineImageNoise(normalizeMarkdownPreviewContent(props.value)),
    [props.value]
  )

  return (
    <div
      className={cn(
        'bg-background/70 border-border/60 max-w-full min-w-0 rounded-md border p-3',
        props.className
      )}
    >
      {markdownValue && (
        <AuditMarkdown searchQuery={props.searchQuery}>
          {markdownValue}
        </AuditMarkdown>
      )}
      <InlineImageGrid
        images={images}
        itemId='inline-images'
        className={markdownValue ? 'mt-3' : undefined}
        onPreviewOpen={props.onPreviewOpen}
      />
    </div>
  )
}

export function RenderedContentBlock(props: {
  value: string
  searchQuery?: string
  ariaLabel?: string
  onPreviewOpen?: PreviewOpenHandler
  className?: string
}) {
  const preview = useMemo(
    () => parseStructuredPreview(props.value),
    [props.value]
  )
  const images = useMemo(
    () => (preview.type === 'json' ? detectImagePreviews(props.value) : []),
    [preview.type, props.value]
  )

  if (preview.type === 'json') {
    return (
      <div className='flex min-w-0 flex-col gap-2'>
        <CodePayloadBlock
          value={preview.formatted}
          searchQuery={props.searchQuery}
          ariaLabel={props.ariaLabel}
          defaultMaxHeightClassName='max-h-80'
          className={props.className}
        />
        <InlineImageGrid
          images={images}
          itemId='inline-json-images'
          onPreviewOpen={props.onPreviewOpen}
        />
      </div>
    )
  }

  return (
    <RenderedMarkdownContent
      value={props.value}
      searchQuery={props.searchQuery}
      onPreviewOpen={props.onPreviewOpen}
      className={props.className}
    />
  )
}

export function TextBlock(props: {
  title: string
  titleKey?: string
  value: string
  meta?: string
  badgeLabel?: string
  searchQuery?: string
  targetId?: string
  disablePreview?: boolean
  extraAction?: ReactNode
  emptyFallback?: ReactNode
  onPreviewOpen?: PreviewOpenHandler
}) {
  const { t } = useTranslation()
  const headingId = props.targetId ? `${props.targetId}-heading` : undefined

  if (!props.value) {
    return (
      <section
        id={props.targetId}
        tabIndex={props.targetId ? -1 : undefined}
        aria-labelledby={headingId}
        className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-2 rounded-md focus-visible:ring-2 focus-visible:outline-none'
      >
        <SectionTitle
          title={props.title}
          titleKey={props.titleKey}
          headingId={headingId}
          description={props.meta}
          badgeLabel={props.badgeLabel}
          action={props.extraAction}
        />
        {props.emptyFallback ?? <InlineEmptyNote />}
      </section>
    )
  }

  return (
    <section
      id={props.targetId}
      tabIndex={props.targetId ? -1 : undefined}
      aria-labelledby={headingId}
      className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-2 rounded-md focus-visible:ring-2 focus-visible:outline-none'
    >
      <SectionTitle
        title={props.title}
        titleKey={props.titleKey}
        headingId={headingId}
        description={props.meta}
        badgeLabel={props.badgeLabel}
        action={
          <div className='flex items-center gap-1.5'>
            {props.extraAction}
            <AuditCopyButton
              value={props.value}
              tooltip={t('Copy')}
              className='max-sm:min-h-11'
            >
              {t('Copy')}
            </AuditCopyButton>
          </div>
        }
      />
      {props.disablePreview ? (
        <CodePayloadBlock
          value={props.value}
          searchQuery={props.searchQuery}
          ariaLabel={props.title}
          defaultMaxHeightClassName='max-h-[48vh]'
        />
      ) : (
        <RenderedContentBlock
          value={props.value}
          searchQuery={props.searchQuery}
          ariaLabel={props.title}
          onPreviewOpen={props.onPreviewOpen}
        />
      )}
    </section>
  )
}

export function StructuredPreviewPanel(props: {
  title: string
  value: unknown
  rawValue?: string
  searchQuery?: string
  targetId?: string
  onPreviewOpen?: PreviewOpenHandler
}) {
  const { t } = useTranslation()
  const preview = useMemo(
    () => parseStructuredPreview(props.value),
    [props.value]
  )
  const images = useMemo(
    () => (preview.type === 'json' ? detectImagePreviews(props.value) : []),
    [preview.type, props.value]
  )
  const copyValue = props.rawValue ?? preview.formatted
  const headingId = props.targetId ? `${props.targetId}-heading` : undefined

  if (preview.type === 'empty') {
    return (
      <div
        id={props.targetId}
        tabIndex={props.targetId ? -1 : undefined}
        aria-labelledby={headingId}
        className='flex scroll-mt-4 flex-col gap-2'
      >
        <h4 id={headingId} className='text-sm font-medium'>
          {props.title}
        </h4>
        <InlineEmptyNote />
      </div>
    )
  }

  return (
    <div
      id={props.targetId}
      tabIndex={props.targetId ? -1 : undefined}
      aria-labelledby={headingId}
      className='flex scroll-mt-4 flex-col gap-2'
    >
      <div className='flex items-center justify-between gap-2'>
        <h4 id={headingId} className='text-sm font-medium'>
          {props.title}
        </h4>
        <AuditCopyButton
          value={copyValue}
          tooltip={t('Copy Raw')}
          className='max-sm:min-h-11'
        >
          {t('Copy Raw')}
        </AuditCopyButton>
      </div>
      {preview.type === 'text' ? (
        <RenderedMarkdownContent
          value={preview.formatted}
          searchQuery={props.searchQuery}
          onPreviewOpen={props.onPreviewOpen}
        />
      ) : (
        <>
          <CodePayloadBlock
            value={preview.formatted}
            searchQuery={props.searchQuery}
            ariaLabel={props.title}
            defaultMaxHeightClassName='max-h-72'
          />
          <InlineImageGrid
            images={images}
            itemId='structured-images'
            onPreviewOpen={props.onPreviewOpen}
          />
        </>
      )}
    </div>
  )
}

export function ToolEventCard(props: {
  event: AuditToolCall
  sequenceLabel?: string
  searchQuery?: string
  targetId?: string
  onPreviewOpen?: PreviewOpenHandler
}) {
  const { t } = useTranslation()
  const isResult = props.event.kind === 'result'
  let borderClassName =
    'border-amber-500/35 bg-amber-500/[0.05] dark:border-amber-400/30 dark:bg-amber-500/[0.06]'
  let chipClassName =
    'border-amber-600/30 bg-background/95 text-amber-800 dark:border-amber-400/30 dark:text-amber-300'
  let eventLabel = t('Tool Call')

  if (isResult) {
    if (props.event.isError) {
      borderClassName =
        'border-red-500/35 bg-red-500/[0.05] dark:border-red-400/30 dark:bg-red-500/[0.06]'
      chipClassName =
        'border-red-600/30 bg-background/95 text-red-700 dark:border-red-400/30 dark:text-red-300'
      eventLabel = t('Tool Error Result')
    } else {
      borderClassName =
        'border-emerald-500/35 bg-emerald-500/[0.05] dark:border-emerald-400/30 dark:bg-emerald-500/[0.06]'
      chipClassName =
        'border-emerald-600/30 bg-background/95 text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-300'
      eventLabel = t('Tool Result')
    }
  }

  const panelValue = isResult
    ? (props.event.outputValue ?? props.event.output)
    : (props.event.inputValue ?? props.event.input)
  const panelRawValue = isResult ? props.event.output : props.event.input
  const toolDisplayName = props.event.name || t('Unnamed Tool')
  const trimmedQuery = props.searchQuery?.trim().toLowerCase() ?? ''
  const visibleToolText = [
    toolDisplayName,
    props.event.id,
    props.event.type,
    panelRawValue,
    ...props.event.inputFields.flatMap((field) => [field.name, field.value]),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  const rawOnlyMatch =
    Boolean(trimmedQuery) &&
    !visibleToolText.includes(trimmedQuery) &&
    props.event.raw.toLowerCase().includes(trimmedQuery)

  const headingId = props.targetId ? `${props.targetId}-heading` : undefined

  return (
    <article
      id={props.targetId}
      tabIndex={props.targetId ? -1 : undefined}
      aria-labelledby={headingId}
      className={cn(
        'focus-visible:ring-ring/50 min-w-0 scroll-mt-4 rounded-md border p-3 focus-visible:ring-2 focus-visible:outline-none',
        borderClassName
      )}
    >
      <div className='mb-3 flex min-w-0 flex-wrap items-center gap-2'>
        <span
          id={headingId}
          className='inline-flex min-w-0 flex-wrap items-center gap-2'
        >
          {props.sequenceLabel && (
            <Badge variant='outline' className='font-mono text-xs tabular-nums'>
              #{props.sequenceLabel}
            </Badge>
          )}
          <span
            className={cn(
              'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium',
              chipClassName
            )}
          >
            {eventLabel}
          </span>
          <span className='min-w-0 font-mono text-sm font-medium break-all'>
            {props.searchQuery
              ? renderSearchHighlights(
                  toolDisplayName,
                  props.searchQuery,
                  'tool-name'
                )
              : toolDisplayName}
          </span>
        </span>
        {props.event.id && (
          <InlineCopyChip
            label={`${t('Call ID')}: ${props.event.id}`}
            copyValue={props.event.id}
            ariaLabel={t('Copy Call ID')}
            searchQuery={props.searchQuery}
          />
        )}
        {props.event.type && (
          <Badge variant='outline' className='max-w-full font-mono text-xs'>
            {props.searchQuery
              ? renderSearchHighlights(
                  props.event.type,
                  props.searchQuery,
                  'tool-type'
                )
              : props.event.type}
          </Badge>
        )}
      </div>

      {!isResult && props.event.inputFields.length > 0 && (
        <div className='mb-3'>
          <h4 className='mb-2 text-xs font-semibold'>{t('Arguments')}</h4>
          <KeyValueList
            rows={props.event.inputFields}
            searchQuery={props.searchQuery}
          />
        </div>
      )}

      <div className='mt-3 flex flex-col gap-3'>
        {(isResult || props.event.inputFields.length === 0) && (
          <StructuredPreviewPanel
            title={
              isResult ? t('Structured Result') : t('Structured Arguments')
            }
            value={panelValue}
            rawValue={panelRawValue}
            searchQuery={props.searchQuery}
            onPreviewOpen={props.onPreviewOpen}
          />
        )}
        <RawEventDebugBlock
          title='Raw Tool Event'
          value={props.event.raw}
          searchQuery={props.searchQuery}
          autoExpandOnMatch={rawOnlyMatch}
        />
      </div>
    </article>
  )
}

export function ConversationCard(props: {
  item: AuditConversationItem
  originalIndex: number
  targetPrefix: string
  searchQuery?: string
  activeJumpTargetId?: string
  activeJumpNonce?: number
  onPreviewOpen?: PreviewOpenHandler
}) {
  const { t } = useTranslation()
  const isStandaloneSingleTool =
    props.item.parts.length === 1 && Boolean(props.item.parts[0]?.toolCall)
  const rawMessageEvent = props.item.raw
  const roleStyle = getRoleStyle(props.item.role)
  const RoleIcon = roleStyle.icon
  const targetId = conversationTargetId(
    props.targetPrefix,
    props.item.id,
    props.originalIndex
  )
  const copyText = useMemo(
    () => extractConversationCopyText(props.item),
    [props.item]
  )
  const isLongMessage =
    !isStandaloneSingleTool &&
    (copyText.length > LONG_MESSAGE_CHAR_THRESHOLD ||
      copyText.split('\n').length > LONG_MESSAGE_LINE_THRESHOLD)
  const trimmedQuery = props.searchQuery?.trim().toLowerCase() ?? ''
  const hasSearchMatchInBody =
    Boolean(trimmedQuery) && copyText.toLowerCase().includes(trimmedQuery)
  const rawOnlyMatch =
    Boolean(trimmedQuery) &&
    !hasSearchMatchInBody &&
    !props.item.role.toLowerCase().includes(trimmedQuery) &&
    !(props.item.title ?? '').toLowerCase().includes(trimmedQuery) &&
    rawMessageEvent.toLowerCase().includes(trimmedQuery)
  const jumpTargetsNestedTool = Boolean(
    props.activeJumpTargetId &&
    props.activeJumpTargetId.startsWith(`${targetId}-tool-`)
  )
  // manualExpanded lets users collapse even search-expanded cards (F7); jump auto-expands nested tools (F2, F4)
  const [manualExpanded, setManualExpanded] = useState<boolean | null>(null)
  useEffect(() => {
    setManualExpanded(null)
  }, [trimmedQuery, props.activeJumpTargetId, props.activeJumpNonce])

  const effectiveExpanded =
    manualExpanded ?? (hasSearchMatchInBody || jumpTargetsNestedTool)
  const isClamped = isLongMessage && !effectiveExpanded
  const showCollapseButton = isLongMessage && effectiveExpanded
  const headingId = `${targetId}-heading`
  const standaloneAriaLabel = `#${props.originalIndex + 1} ${
    props.item.parts[0]?.toolCall?.name || props.item.role
  }`

  return (
    <article
      id={targetId}
      tabIndex={-1}
      aria-labelledby={isStandaloneSingleTool ? undefined : headingId}
      aria-label={isStandaloneSingleTool ? standaloneAriaLabel : undefined}
      className={cn(
        'focus-visible:ring-ring/50 min-w-0 scroll-mt-4 rounded-md border p-3 focus-visible:ring-2 focus-visible:outline-none',
        isStandaloneSingleTool
          ? 'border-border/70 bg-card'
          : roleStyle.cardClassName
      )}
    >
      {!isStandaloneSingleTool && (
        <div className='mb-2.5 flex flex-wrap items-center justify-between gap-2'>
          <div
            id={headingId}
            className='flex min-w-0 flex-wrap items-center gap-2'
          >
            <Badge variant='outline' className='font-mono text-xs tabular-nums'>
              #{props.originalIndex + 1}
            </Badge>
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium',
                roleStyle.chipClassName
              )}
            >
              <RoleIcon className='size-3.5 shrink-0' aria-hidden='true' />
              <span>
                {props.searchQuery
                  ? renderSearchHighlights(
                      props.item.role,
                      props.searchQuery,
                      'role'
                    )
                  : props.item.role}
              </span>
            </span>
            {props.item.title && (
              <Badge variant='outline' className='text-xs'>
                {props.searchQuery
                  ? renderSearchHighlights(
                      props.item.title,
                      props.searchQuery,
                      'title'
                    )
                  : props.item.title}
              </Badge>
            )}
          </div>
          <div className='flex items-center gap-1'>
            {/* Only show top Collapse button when expanded; clamped state uses bottom button only (F9) */}
            {showCollapseButton && (
              <Button
                type='button'
                variant='ghost'
                size='sm'
                className='h-7 px-2 text-xs max-sm:min-h-11'
                onClick={() => setManualExpanded(false)}
              >
                {t('Collapse view')}
              </Button>
            )}
            {copyText && (
              <AuditCopyButton
                value={copyText}
                variant='ghost'
                size='sm'
                className='h-7 px-2 text-xs max-sm:min-h-11'
                tooltip={t('Copy message')}
              >
                {t('Copy')}
              </AuditCopyButton>
            )}
          </div>
        </div>
      )}
      <div className={cn(isClamped && 'relative max-h-72 overflow-hidden')}>
        <ContentParts
          parts={props.item.parts}
          parentSequence={props.originalIndex + 1}
          isStandaloneSingleTool={isStandaloneSingleTool}
          searchQuery={props.searchQuery}
          toolTargetPrefix={
            !isStandaloneSingleTool
              ? {
                  prefix: props.targetPrefix,
                  itemId: props.item.id,
                  originalIndex: props.originalIndex,
                }
              : undefined
          }
          onPreviewOpen={props.onPreviewOpen}
        />
        {isClamped && (
          <div className='from-background/95 pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t to-transparent' />
        )}
      </div>
      {isClamped && (
        <div className='mt-2 flex justify-center'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            className='h-7 px-3 text-xs max-sm:min-h-11'
            onClick={() => setManualExpanded(true)}
          >
            {t('Expand full height')}
          </Button>
        </div>
      )}
      {!isStandaloneSingleTool && rawMessageEvent && (
        <div className='mt-3'>
          <RawEventDebugBlock
            title='Raw Message Event'
            value={rawMessageEvent}
            searchQuery={props.searchQuery}
            autoExpandOnMatch={rawOnlyMatch}
          />
        </div>
      )}
    </article>
  )
}

export function ReasoningBlock(props: {
  parts: AuditContentPart[]
  targetId: string
  searchQuery?: string
  onPreviewOpen?: PreviewOpenHandler
}) {
  const { t } = useTranslation()
  const [manualExpanded, setManualExpanded] = useState<boolean | null>(null)
  const combinedText = useMemo(
    () =>
      props.parts
        .map((part) => part.text)
        .filter(Boolean)
        .join('\n\n'),
    [props.parts]
  )
  const trimmedQuery = props.searchQuery?.trim().toLowerCase() ?? ''
  useEffect(() => {
    setManualExpanded(null)
  }, [trimmedQuery])

  const hasSearchHit =
    Boolean(trimmedQuery) && combinedText.toLowerCase().includes(trimmedQuery)
  const isLongReasoning =
    combinedText.length > REASONING_CHAR_THRESHOLD ||
    combinedText.split('\n').length > REASONING_LINE_THRESHOLD
  const effectiveExpanded = manualExpanded ?? hasSearchHit
  const isClamped = isLongReasoning && !effectiveExpanded
  const showCollapseButton = isLongReasoning && effectiveExpanded
  const headingId = `${props.targetId}-heading`

  return (
    <section
      id={props.targetId}
      tabIndex={-1}
      aria-labelledby={headingId}
      className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-2 rounded-md focus-visible:ring-2 focus-visible:outline-none'
    >
      <SectionTitle
        title={t('Reasoning / Thinking')}
        headingId={headingId}
        icon={Brain}
        action={
          <div className='flex items-center gap-1.5'>
            {showCollapseButton && (
              <Button
                type='button'
                variant='ghost'
                size='sm'
                className='h-7 px-2 text-xs max-sm:min-h-11'
                onClick={() => setManualExpanded(false)}
              >
                {t('Collapse view')}
              </Button>
            )}
            {combinedText && (
              <AuditCopyButton
                value={combinedText}
                tooltip={t('Copy')}
                className='h-7 px-2 text-xs max-sm:min-h-11'
              >
                {t('Copy')}
              </AuditCopyButton>
            )}
          </div>
        }
      />
      <div className={cn(isClamped && 'relative max-h-48 overflow-hidden')}>
        <ContentParts
          parts={props.parts}
          searchQuery={props.searchQuery}
          onPreviewOpen={props.onPreviewOpen}
        />
        {isClamped && (
          <div className='from-background/95 pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t to-transparent' />
        )}
      </div>
      {isClamped && (
        <div className='flex justify-center'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            className='h-7 px-3 text-xs max-sm:min-h-11'
            onClick={() => setManualExpanded(true)}
          >
            {t('Expand full height')}
          </Button>
        </div>
      )}
    </section>
  )
}

export function ContentParts(props: {
  parts: AuditContentPart[]
  parentSequence?: number
  isStandaloneSingleTool?: boolean
  searchQuery?: string
  toolTargetPrefix?: {
    prefix: string
    itemId: string
    originalIndex: number
  }
  onPreviewOpen?: PreviewOpenHandler
}) {
  const { t } = useTranslation()
  if (props.parts.length === 0) return <InlineEmptyNote />
  const keyedParts = withStableKeys(props.parts, (part) =>
    part.toolCall
      ? `tool:${part.toolCall.kind}:${part.toolCall.id ?? part.toolCall.name}`
      : `part:${part.type}:${part.text.length}:${part.text.slice(0, 24)}`
  )
  let toolOccurrence = 0

  return (
    <div className='flex flex-col gap-2.5'>
      {keyedParts.map(({ key, item: part }) => {
        if (part.toolCall) {
          const currentToolIndex = toolOccurrence
          toolOccurrence += 1
          let sequenceLabel: string | undefined
          if (props.parentSequence !== undefined) {
            sequenceLabel = props.isStandaloneSingleTool
              ? String(props.parentSequence)
              : `${props.parentSequence}.${currentToolIndex + 1}`
          }
          const targetId = props.toolTargetPrefix
            ? conversationToolTargetId(
                props.toolTargetPrefix.prefix,
                props.toolTargetPrefix.itemId,
                props.toolTargetPrefix.originalIndex,
                currentToolIndex
              )
            : undefined
          return (
            <ToolEventCard
              key={key}
              event={part.toolCall}
              sequenceLabel={sequenceLabel}
              searchQuery={props.searchQuery}
              targetId={targetId}
              onPreviewOpen={props.onPreviewOpen}
            />
          )
        }

        const imagePreviewItem = buildImagePartPreviewItem(part)
        const structuredTitle = part.renderAsMarkdown
          ? undefined
          : contentPartStructuredTitle(part.type, t)
        const showPartType =
          !part.renderAsMarkdown && !isPlainTextPartType(part.type)

        let partBody: ReactNode = null
        if (structuredTitle) {
          partBody = (
            <StructuredPreviewPanel
              title={structuredTitle}
              value={part.text}
              rawValue={part.text}
              searchQuery={props.searchQuery}
              onPreviewOpen={props.onPreviewOpen}
            />
          )
        } else if (!imagePreviewItem) {
          partBody = (
            <RenderedContentBlock
              value={part.text}
              searchQuery={props.searchQuery}
              ariaLabel={part.type || t('Code payload')}
              onPreviewOpen={props.onPreviewOpen}
            />
          )
        }

        return (
          <div key={key} className='flex flex-col gap-1.5'>
            {imagePreviewItem?.images?.[0] ? (
              <AuditImageCard
                image={imagePreviewItem.images[0]}
                index={0}
                label={t('Image')}
                typeBadge={part.type}
                compact
                onClick={
                  props.onPreviewOpen
                    ? () => props.onPreviewOpen?.(imagePreviewItem, 0)
                    : undefined
                }
              />
            ) : (
              showPartType && (
                <Badge variant='outline' className='w-fit text-xs'>
                  {part.type}
                </Badge>
              )
            )}
            {partBody}
          </div>
        )
      })}
    </div>
  )
}

export function ToolParameterTable(props: {
  rows: ToolParameterRow[]
  searchQuery?: string
}) {
  const { t } = useTranslation()
  const keyedRows = withStableKeys(
    props.rows,
    (row) => `${row.name}:${row.type}`
  )
  return (
    <>
      <div className='border-border/70 hidden overflow-hidden rounded-md border sm:block'>
        <Table className='table-fixed text-xs [&_td]:text-xs [&_td]:font-normal [&_th]:h-9 [&_th]:text-xs'>
          <TableHeader className='bg-muted/40'>
            <TableRow>
              <TableHead className='w-[26%]'>{t('Name')}</TableHead>
              <TableHead className='w-[20%]'>{t('Type')}</TableHead>
              <TableHead className='w-[14%]'>{t('Required')}</TableHead>
              <TableHead className='w-[40%]'>{t('Description')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className='[&>tr]:h-auto'>
            {keyedRows.map(({ key, item: row }) => {
              let descriptionNode: ReactNode = '-'
              if (row.description) {
                descriptionNode = props.searchQuery
                  ? renderSearchHighlights(
                      row.description,
                      props.searchQuery,
                      `tp-d-${key}`
                    )
                  : row.description
              }
              return (
                <TableRow key={key}>
                  <TableCell className='py-2 align-top font-mono font-medium break-all whitespace-normal'>
                    {props.searchQuery
                      ? renderSearchHighlights(
                          row.name,
                          props.searchQuery,
                          `tp-n-${key}`
                        )
                      : row.name}
                  </TableCell>
                  <TableCell className='py-2 align-top font-mono break-all whitespace-normal'>
                    {props.searchQuery
                      ? renderSearchHighlights(
                          row.type,
                          props.searchQuery,
                          `tp-t-${key}`
                        )
                      : row.type}
                  </TableCell>
                  <TableCell className='py-2 align-top whitespace-normal'>
                    {row.required ? t('Yes') : t('No')}
                  </TableCell>
                  <TableCell className='text-muted-foreground py-2 align-top break-words whitespace-normal'>
                    {descriptionNode}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      <div className='flex flex-col gap-2 sm:hidden'>
        {keyedRows.map(({ key, item: row }) => (
          <div
            key={`mobile-${key}`}
            className='border-border/70 bg-muted/20 rounded-md border p-2.5 text-xs'
          >
            <div className='flex flex-wrap items-center gap-1.5'>
              <span className='font-mono font-medium break-all'>
                {props.searchQuery
                  ? renderSearchHighlights(
                      row.name,
                      props.searchQuery,
                      `tpm-n-${key}`
                    )
                  : row.name}
              </span>
              <Badge variant='outline' className='font-mono text-xs'>
                {props.searchQuery
                  ? renderSearchHighlights(
                      row.type,
                      props.searchQuery,
                      `tpm-t-${key}`
                    )
                  : row.type}
              </Badge>
              {row.required && (
                <Badge variant='secondary' className='text-xs'>
                  {t('Required')}
                </Badge>
              )}
            </div>
            {row.description && (
              <p className='text-muted-foreground mt-1.5 break-words'>
                {props.searchQuery
                  ? renderSearchHighlights(
                      row.description,
                      props.searchQuery,
                      `tpm-d-${key}`
                    )
                  : row.description}
              </p>
            )}
          </div>
        ))}
      </div>
    </>
  )
}

export function ToolDefinitionDetails(props: {
  tool: AuditToolDefinition
  searchQuery?: string
}) {
  const { t } = useTranslation()
  const parsed = parseToolDefinition(props.tool.raw)
  const parameters = parsed ? extractToolParameterRows(parsed) : []
  const configRows = parsed ? extractToolConfigRows(parsed) : []

  if (parameters.length > 0) {
    return (
      <div className='flex flex-col gap-2'>
        <h4 className='text-xs font-semibold'>{t('Parameters')}</h4>
        <ToolParameterTable rows={parameters} searchQuery={props.searchQuery} />
      </div>
    )
  }

  if (configRows.length > 0) {
    return (
      <div className='flex flex-col gap-2'>
        <h4 className='text-xs font-semibold'>{t('Configuration')}</h4>
        <KeyValueList rows={configRows} searchQuery={props.searchQuery} />
      </div>
    )
  }

  return <InlineEmptyNote label={t('No parsed fields')} />
}
