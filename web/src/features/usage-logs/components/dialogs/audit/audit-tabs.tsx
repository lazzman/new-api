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
  ChevronDown,
  Code2,
  MessagesSquare,
  Settings2,
  Wrench,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

import type {
  AuditField,
  AuditToolCall,
  AuditToolDefinition,
  AuditViewModel,
} from '../../../lib/audit'
import {
  conversationTargetId,
  countTextMatches,
  matchesSearchQuery,
  matchesToolCall,
  matchesToolDefinition,
  serializeHeaders,
  toolCallTargetId,
  toolDefinitionTargetId,
  withStableKeys,
} from '../../../lib/audit-dialog-utils'
import {
  ConversationCard,
  ReasoningBlock,
  TextBlock,
  ToolDefinitionDetails,
  ToolEventCard,
} from './audit-cards'
import {
  buildRoutingFields,
  filterExchangeData,
  matchesSseSummary,
  renderSearchHighlights,
} from './audit-helpers'
import {
  AuditCopyButton,
  FieldGrid,
  HeaderTable,
  InlineCopyChip,
  InlineEmptyNote,
  KeyValueList,
  SearchEmptyFallback,
  SectionTitle,
} from './audit-primitives'
import {
  EXCHANGE_TARGET_IDS,
  RAW_TARGET_IDS,
  REQUEST_TARGET_IDS,
  ROUTING_FIELD_NAMES,
  TOOL_TARGET_IDS,
  type AuditSectionKey,
  type IndexedEntry,
  type OtherSectionMatch,
  type PreviewOpenHandler,
} from './types'

function SseSummaryBlock(props: {
  view: AuditViewModel
  searchQuery: string
  targetId?: string
}) {
  const { t } = useTranslation()
  const sse = props.view.response.sse
  if (!sse) return null
  const rows: AuditField[] = [
    { name: 'Event Count', value: String(sse.eventCount) },
    { name: 'JSON Events', value: String(sse.jsonEventCount) },
    { name: 'Completed', value: sse.completed ? t('Yes') : t('No') },
    { name: 'DONE Received', value: sse.done ? t('Yes') : t('No') },
  ]
  const filteredTypes = props.searchQuery.trim()
    ? sse.eventTypes.filter((row) =>
        matchesSearchQuery(props.searchQuery, row.name, row.value)
      )
    : sse.eventTypes

  const headingId = props.targetId ? `${props.targetId}-heading` : undefined

  return (
    <section
      id={props.targetId}
      tabIndex={props.targetId ? -1 : undefined}
      aria-labelledby={headingId}
      className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-3 rounded-md focus-visible:ring-2 focus-visible:outline-none'
    >
      <SectionTitle title={t('SSE Event Summary')} headingId={headingId} />
      <FieldGrid
        rows={rows}
        view={props.view}
        searchQuery={props.searchQuery}
      />
      {filteredTypes.length > 0 && (
        <div className='flex flex-col gap-2'>
          <h4 className='text-xs font-semibold'>{t('Event Types')}</h4>
          <KeyValueList rows={filteredTypes} searchQuery={props.searchQuery} />
        </div>
      )}
    </section>
  )
}

export function ExchangeTab(props: {
  view: AuditViewModel
  upstreamRequestId?: string
  activeJumpTargetId?: string
  activeJumpNonce?: number
  searchQuery: string
  otherMatches: OtherSectionMatch[]
  onSelectSection: (section: AuditSectionKey) => void
  onClearSearch: () => void
  onOpenTools: () => void
  onJumpToTarget: (targetId: string) => void
  onJumpToRawResponse: () => void
  onPreviewOpen?: PreviewOpenHandler
}) {
  const { t } = useTranslation()
  const query = props.searchQuery.trim()
  const filtered = useMemo(
    () => filterExchangeData(props.view, query, t),
    [props.view, query, t]
  )
  const hasToolCalls = filtered.responseToolCalls.length > 0
  const responseError = props.view.response.error
  const showErrorBlock = filtered.showError && Boolean(responseError)
  const showFinalReplyBlock =
    filtered.showFinalReply ||
    (!query &&
      (Boolean(props.view.response.text) ||
        (props.view.response.toolCalls.length === 0 && !responseError)))
  const [inlineToolsOverride, setInlineToolsOverride] = useState<
    boolean | null
  >(null)
  useEffect(() => {
    setInlineToolsOverride(null)
  }, [query, props.activeJumpTargetId, props.activeJumpNonce])
  const jumpTargetsInlineTools =
    props.activeJumpTargetId === EXCHANGE_TARGET_IDS.toolCalls
  const defaultToolsExpanded =
    Boolean(query) ||
    jumpTargetsInlineTools ||
    (!showFinalReplyBlock && hasToolCalls)
  const inlineToolsExpanded = inlineToolsOverride ?? defaultToolsExpanded

  if (query && !filtered.hasAnyMatch) {
    return (
      <SearchEmptyFallback
        searchQuery={query}
        otherMatches={props.otherMatches}
        onSelectSection={props.onSelectSection}
        onClearSearch={props.onClearSearch}
      />
    )
  }

  const keyedSystemEntries = withStableKeys(
    filtered.systemEntries,
    ({ item, originalIndex }) => `system:${originalIndex}:${item.id}`
  )
  const keyedMessageEntries = withStableKeys(
    filtered.messageEntries,
    ({ item, originalIndex }) => `message:${originalIndex}:${item.id}`
  )
  const keyedResponseToolCalls = withStableKeys(
    filtered.responseToolCalls,
    ({ item: call, originalIndex }) =>
      `resp-call:${originalIndex}:${call.kind}:${call.id ?? call.name}`
  )

  const showSystemBlock = keyedSystemEntries.length > 0
  const showMessagesBlock = keyedMessageEntries.length > 0 || !query
  const hasCompactMetrics =
    filtered.usageRows.length > 0 || filtered.finishRows.length > 0

  const hasResponseBlock =
    showErrorBlock ||
    filtered.reasoningParts.length > 0 ||
    showFinalReplyBlock ||
    hasToolCalls ||
    hasCompactMetrics

  const hasConversationBlock = showSystemBlock || showMessagesBlock
  const firstMessageEntry = keyedMessageEntries[0]?.item
  // Jump directly to first message card ID so desktop outline and mobile jump select stay synced (F18)
  const firstMessageTargetId = firstMessageEntry
    ? conversationTargetId(
        'message',
        firstMessageEntry.item.id,
        firstMessageEntry.originalIndex
      )
    : EXCHANGE_TARGET_IDS.messages
  const latestMessageEntry =
    keyedMessageEntries.length > 1
      ? keyedMessageEntries.at(-1)?.item
      : undefined
  const latestMessageTargetId = latestMessageEntry
    ? conversationTargetId(
        'message',
        latestMessageEntry.item.id,
        latestMessageEntry.originalIndex
      )
    : undefined

  return (
    <div className='flex flex-col gap-5'>
      {/* Direction B: Upstream error / Response outcome first for immediate triage */}
      {showErrorBlock && responseError && (
        <section
          id={EXCHANGE_TARGET_IDS.error}
          tabIndex={-1}
          aria-labelledby={`${EXCHANGE_TARGET_IDS.error}-heading`}
          className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-2.5 rounded-md border border-red-500/35 bg-red-500/[0.06] p-3.5 focus-visible:ring-2 focus-visible:outline-none dark:border-red-400/30 dark:bg-red-500/[0.08]'
        >
          <div className='flex min-w-0 flex-wrap items-start justify-between gap-2'>
            <div className='flex min-w-0 flex-wrap items-center gap-2'>
              <AlertTriangle
                className='size-4 shrink-0 text-red-700 dark:text-red-300'
                aria-hidden='true'
              />
              <h3
                id={`${EXCHANGE_TARGET_IDS.error}-heading`}
                className='text-sm font-semibold text-red-800 dark:text-red-300'
              >
                {t('Upstream Error')}
              </h3>
              {responseError.type && (
                <Badge
                  variant='outline'
                  className='bg-background/90 border-red-600/30 font-mono text-xs text-red-700 dark:border-red-400/30 dark:text-red-300'
                >
                  {query
                    ? renderSearchHighlights(
                        responseError.type,
                        query,
                        'err-type'
                      )
                    : responseError.type}
                </Badge>
              )}
              {responseError.code && (
                <Badge
                  variant='outline'
                  className='bg-background/90 border-red-600/30 font-mono text-xs text-red-700 dark:border-red-400/30 dark:text-red-300'
                >
                  {query
                    ? renderSearchHighlights(
                        responseError.code,
                        query,
                        'err-code'
                      )
                    : responseError.code}
                </Badge>
              )}
              {responseError.status && (
                <Badge
                  variant='outline'
                  className='bg-background/90 border-red-600/30 font-mono text-xs text-red-700 dark:border-red-400/30 dark:text-red-300'
                >
                  {query
                    ? renderSearchHighlights(
                        responseError.status,
                        query,
                        'err-status'
                      )
                    : responseError.status}
                </Badge>
              )}
              {responseError.param && (
                <InlineCopyChip
                  label={t('Param: {{param}}', { param: responseError.param })}
                  copyValue={responseError.param}
                  ariaLabel={t('Copy error parameter')}
                  searchQuery={query}
                  className='bg-background/90 border-red-600/30 text-red-700 dark:border-red-400/30 dark:text-red-300'
                />
              )}
              {props.upstreamRequestId && (
                <InlineCopyChip
                  label={`${t('Upstream Request ID')}: ${props.upstreamRequestId}`}
                  copyValue={props.upstreamRequestId}
                  ariaLabel={t('Copy {{field}}', {
                    field: t('Upstream Request ID'),
                  })}
                  searchQuery={query}
                  className='bg-background/90 border-red-600/30 text-red-700 dark:border-red-400/30 dark:text-red-300'
                />
              )}
            </div>
            <div className='flex flex-wrap items-center gap-1.5'>
              <AuditCopyButton
                value={responseError.message}
                tooltip={t('Copy')}
                className='h-7 px-2 text-xs max-sm:min-h-11'
              >
                {t('Copy')}
              </AuditCopyButton>
              {props.view.response.raw && (
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  className='h-7 gap-1.5 px-2.5 text-xs max-sm:min-h-11'
                  onClick={props.onJumpToRawResponse}
                >
                  <Code2 className='size-3.5' aria-hidden='true' />
                  {t('Inspect Raw Response')}
                </Button>
              )}
            </div>
          </div>
          <p className='text-foreground font-mono text-xs leading-relaxed [overflow-wrap:anywhere] break-words whitespace-pre-wrap'>
            {query
              ? renderSearchHighlights(responseError.message, query, 'err-msg')
              : responseError.message}
          </p>
        </section>
      )}

      {filtered.reasoningParts.length > 0 && (
        <ReasoningBlock
          parts={filtered.reasoningParts}
          targetId={EXCHANGE_TARGET_IDS.reasoning}
          searchQuery={query}
          onPreviewOpen={props.onPreviewOpen}
        />
      )}

      {showFinalReplyBlock && (
        <TextBlock
          title={t('Final Reply')}
          value={props.view.response.text}
          searchQuery={query}
          targetId={EXCHANGE_TARGET_IDS.final}
          extraAction={
            !query && props.view.request.messages.length > 0 ? (
              <Button
                type='button'
                variant='ghost'
                size='sm'
                className='h-8 px-2 text-xs max-sm:min-h-11'
                onClick={() => props.onJumpToTarget(firstMessageTargetId)}
              >
                {t('Jump to Messages')}
              </Button>
            ) : undefined
          }
          emptyFallback={
            props.view.response.raw ? (
              <InlineEmptyNote
                label={t(
                  'No assistant reply text was extracted from the raw response.'
                )}
                action={
                  <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    className='h-7 gap-1.5 px-2.5 text-xs max-sm:min-h-11'
                    onClick={props.onJumpToRawResponse}
                  >
                    <Code2 className='size-3.5' aria-hidden='true' />
                    {t('Inspect Raw Response')}
                  </Button>
                }
              />
            ) : undefined
          }
          onPreviewOpen={props.onPreviewOpen}
        />
      )}

      {hasToolCalls && (
        <section
          id={EXCHANGE_TARGET_IDS.toolCalls}
          tabIndex={-1}
          aria-labelledby={`${EXCHANGE_TARGET_IDS.toolCalls}-heading`}
          className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-2.5 rounded-md focus-visible:ring-2 focus-visible:outline-none'
        >
          <div className='border-border/70 bg-muted/20 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2'>
            <button
              type='button'
              aria-expanded={inlineToolsExpanded}
              onClick={() => setInlineToolsOverride(!inlineToolsExpanded)}
              className='focus-visible:ring-ring flex min-w-0 items-center gap-2 rounded-sm text-left text-xs font-medium focus-visible:ring-2 focus-visible:outline-none max-sm:min-h-11'
            >
              <ChevronDown
                className={cn(
                  'text-muted-foreground size-3.5 shrink-0 transition-transform',
                  !inlineToolsExpanded && '-rotate-90'
                )}
                aria-hidden='true'
              />
              <Wrench
                className='text-muted-foreground size-4 shrink-0'
                aria-hidden='true'
              />
              <span id={`${EXCHANGE_TARGET_IDS.toolCalls}-heading`}>
                {t('{{count}} tool events recorded in this response', {
                  count: keyedResponseToolCalls.length,
                })}
              </span>
            </button>
            <div className='flex items-center gap-1.5'>
              {!showFinalReplyBlock &&
                props.view.request.messages.length > 0 && (
                  <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    className='h-7 px-2 text-xs max-sm:min-h-11'
                    onClick={() => props.onJumpToTarget(firstMessageTargetId)}
                  >
                    {t('Jump to Messages')}
                  </Button>
                )}
              <Button
                type='button'
                variant='outline'
                size='sm'
                className='h-7 px-2.5 text-xs max-sm:min-h-11'
                onClick={props.onOpenTools}
              >
                {t('Inspect in Tools')}
              </Button>
            </div>
          </div>
          {inlineToolsExpanded && (
            <div className='flex flex-col gap-2.5'>
              {keyedResponseToolCalls.map(({ key, item: entry }) => (
                <ToolEventCard
                  key={key}
                  event={entry.item}
                  sequenceLabel={String(entry.originalIndex + 1)}
                  searchQuery={query}
                  onPreviewOpen={props.onPreviewOpen}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Compact single-strip response metrics (Usage + Finish Reasons) to avoid splitting reply from conversation (F11) */}
      {hasCompactMetrics && (
        <section
          id={EXCHANGE_TARGET_IDS.usage}
          tabIndex={-1}
          aria-label={t('Usage')}
          className='border-border/70 bg-muted/20 focus-visible:ring-ring/50 flex scroll-mt-4 flex-wrap items-center gap-x-4 gap-y-1.5 rounded-md border px-3 py-2 text-xs focus-visible:ring-2 focus-visible:outline-none'
        >
          {withStableKeys(
            filtered.finishRows,
            (row) => `fin:${row.name}:${row.value}`
          ).map(({ key, item: row }) => (
            <span key={key} className='inline-flex items-center gap-1.5'>
              <span className='text-muted-foreground font-medium'>
                {t('Finish')}:
              </span>
              <Badge variant='outline' className='font-mono text-xs'>
                {query
                  ? renderSearchHighlights(row.value, query, `fin-${key}`)
                  : row.value}
              </Badge>
            </span>
          ))}
          {withStableKeys(
            filtered.usageRows,
            (row) => `use:${row.name}:${row.value}`
          ).map(({ key, item: row }) => (
            <span key={key} className='inline-flex items-center gap-1'>
              <span className='text-muted-foreground'>
                {query
                  ? renderSearchHighlights(row.name, query, `use-k-${key}`)
                  : row.name}
                :
              </span>
              <span className='font-mono font-medium tabular-nums'>
                {query
                  ? renderSearchHighlights(row.value, query, `use-v-${key}`)
                  : row.value}
              </span>
            </span>
          ))}
        </section>
      )}

      {hasResponseBlock && hasConversationBlock && <Separator />}

      {showSystemBlock && (
        <section
          id={EXCHANGE_TARGET_IDS.system}
          tabIndex={-1}
          aria-labelledby={`${EXCHANGE_TARGET_IDS.system}-heading`}
          className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-2.5 rounded-md focus-visible:ring-2 focus-visible:outline-none'
        >
          <SectionTitle
            title={t('System Instructions')}
            headingId={`${EXCHANGE_TARGET_IDS.system}-heading`}
            icon={Settings2}
            count={keyedSystemEntries.length}
          />
          <div className='flex flex-col gap-2.5'>
            {keyedSystemEntries.map(({ key, item: entry }) => (
              <ConversationCard
                key={key}
                item={entry.item}
                originalIndex={entry.originalIndex}
                targetPrefix='system'
                searchQuery={query}
                activeJumpTargetId={props.activeJumpTargetId}
                activeJumpNonce={props.activeJumpNonce}
                onPreviewOpen={props.onPreviewOpen}
              />
            ))}
          </div>
        </section>
      )}

      {showMessagesBlock && (
        <section
          id={EXCHANGE_TARGET_IDS.messages}
          tabIndex={-1}
          aria-labelledby={`${EXCHANGE_TARGET_IDS.messages}-heading`}
          className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-2.5 rounded-md focus-visible:ring-2 focus-visible:outline-none'
        >
          <SectionTitle
            title={t('Messages / Input')}
            headingId={`${EXCHANGE_TARGET_IDS.messages}-heading`}
            icon={MessagesSquare}
            count={keyedMessageEntries.length}
            action={
              latestMessageTargetId ? (
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  className='h-7 px-2 text-xs max-sm:min-h-11'
                  onClick={() => props.onJumpToTarget(latestMessageTargetId)}
                >
                  {t('Jump to Latest')}
                </Button>
              ) : undefined
            }
          />
          {keyedMessageEntries.length > 0 ? (
            <div className='flex flex-col gap-2.5'>
              {keyedMessageEntries.map(({ key, item: entry }) => (
                <ConversationCard
                  key={key}
                  item={entry.item}
                  originalIndex={entry.originalIndex}
                  targetPrefix='message'
                  searchQuery={query}
                  activeJumpTargetId={props.activeJumpTargetId}
                  activeJumpNonce={props.activeJumpNonce}
                  onPreviewOpen={props.onPreviewOpen}
                />
              ))}
            </div>
          ) : (
            <InlineEmptyNote label={t('No messages parsed')} />
          )}
        </section>
      )}
    </div>
  )
}

export function RequestMetadataTab(props: {
  view: AuditViewModel
  requestId?: string
  upstreamRequestId?: string
  createdAt?: number
  channelLabel?: string
  costLabel?: string
  searchQuery: string
  otherMatches: OtherSectionMatch[]
  onSelectSection: (section: AuditSectionKey) => void
  onClearSearch: () => void
}) {
  const { t } = useTranslation()
  const query = props.searchQuery.trim()
  const allRoutingRows = useMemo(
    () =>
      buildRoutingFields(
        props.view,
        props.requestId,
        props.createdAt,
        t,
        props.channelLabel,
        props.costLabel,
        props.upstreamRequestId
      ),
    [
      props.channelLabel,
      props.costLabel,
      props.createdAt,
      props.requestId,
      props.upstreamRequestId,
      props.view,
      t,
    ]
  )
  const routingRows = useMemo(
    () =>
      allRoutingRows.filter((row) =>
        matchesSearchQuery(query, row.name, t(row.name), row.value)
      ),
    [allRoutingRows, query, t]
  )
  const volumeRows = useMemo(
    () =>
      props.view.overview.filter(
        (row) =>
          !ROUTING_FIELD_NAMES.has(row.name) &&
          matchesSearchQuery(query, row.name, t(row.name), row.value)
      ),
    [props.view.overview, query, t]
  )
  const showSse = matchesSseSummary(props.view, query, t)
  const filteredParams = useMemo(
    () =>
      props.view.request.parameters.filter((row) =>
        matchesSearchQuery(query, row.name, row.value)
      ),
    [props.view.request.parameters, query]
  )
  const filteredReqHeaders = useMemo(
    () =>
      props.view.requestHeaders.filter((row) =>
        matchesSearchQuery(query, row.name, row.value)
      ),
    [props.view.requestHeaders, query]
  )
  const filteredResHeaders = useMemo(
    () =>
      props.view.responseHeaders.filter((row) =>
        matchesSearchQuery(query, row.name, row.value)
      ),
    [props.view.responseHeaders, query]
  )

  const totalMatches =
    routingRows.length +
    volumeRows.length +
    (showSse ? 1 : 0) +
    filteredParams.length +
    filteredReqHeaders.length +
    filteredResHeaders.length

  if (query && totalMatches === 0) {
    return (
      <SearchEmptyFallback
        searchQuery={query}
        otherMatches={props.otherMatches}
        onSelectSection={props.onSelectSection}
        onClearSearch={props.onClearSearch}
      />
    )
  }

  const hasAnyHeaders =
    filteredReqHeaders.length > 0 || filteredResHeaders.length > 0

  const headersLabelIds = [
    filteredReqHeaders.length > 0 && `${REQUEST_TARGET_IDS.headers}-request`,
    filteredResHeaders.length > 0 && `${REQUEST_TARGET_IDS.headers}-response`,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className='flex flex-col gap-5'>
      {routingRows.length > 0 && (
        <section
          id={REQUEST_TARGET_IDS.routing}
          tabIndex={-1}
          aria-labelledby={`${REQUEST_TARGET_IDS.routing}-heading`}
          className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-2.5 rounded-md focus-visible:ring-2 focus-visible:outline-none'
        >
          <SectionTitle
            title={t('Protocol & Routing')}
            headingId={`${REQUEST_TARGET_IDS.routing}-heading`}
            count={routingRows.length}
          />
          <FieldGrid rows={routingRows} view={props.view} searchQuery={query} />
        </section>
      )}

      {volumeRows.length > 0 && (
        <section
          id={REQUEST_TARGET_IDS.volume}
          tabIndex={-1}
          aria-labelledby={`${REQUEST_TARGET_IDS.volume}-heading`}
          className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-2.5 rounded-md focus-visible:ring-2 focus-visible:outline-none'
        >
          <SectionTitle
            title={t('Payload & Volume')}
            headingId={`${REQUEST_TARGET_IDS.volume}-heading`}
            count={volumeRows.length}
          />
          <FieldGrid rows={volumeRows} view={props.view} searchQuery={query} />
        </section>
      )}

      {showSse && (
        <>
          <Separator />
          <SseSummaryBlock
            view={props.view}
            searchQuery={query}
            targetId={REQUEST_TARGET_IDS.sse}
          />
        </>
      )}

      {filteredParams.length > 0 && (
        <>
          <Separator />
          <section
            id={REQUEST_TARGET_IDS.parameters}
            tabIndex={-1}
            aria-labelledby={`${REQUEST_TARGET_IDS.parameters}-heading`}
            className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-2.5 rounded-md focus-visible:ring-2 focus-visible:outline-none'
          >
            <SectionTitle
              title={t('Request Parameters')}
              headingId={`${REQUEST_TARGET_IDS.parameters}-heading`}
              count={filteredParams.length}
            />
            <KeyValueList rows={filteredParams} searchQuery={query} />
          </section>
        </>
      )}

      {hasAnyHeaders && (
        <>
          <Separator />
          <section
            id={REQUEST_TARGET_IDS.headers}
            tabIndex={-1}
            aria-labelledby={headersLabelIds || undefined}
            className='focus-visible:ring-ring/50 grid scroll-mt-4 gap-4 rounded-md focus-visible:ring-2 focus-visible:outline-none md:grid-cols-2'
          >
            {filteredReqHeaders.length > 0 && (
              <div className='flex min-w-0 flex-col gap-2'>
                <SectionTitle
                  title={t('Request Headers')}
                  headingId={`${REQUEST_TARGET_IDS.headers}-request`}
                  count={filteredReqHeaders.length}
                  action={
                    <AuditCopyButton
                      value={serializeHeaders(props.view.requestHeaders)}
                      tooltip={t('Copy All')}
                      className='max-sm:min-h-11'
                    >
                      {t('Copy All')}
                    </AuditCopyButton>
                  }
                />
                <HeaderTable rows={filteredReqHeaders} searchQuery={query} />
              </div>
            )}
            {filteredResHeaders.length > 0 && (
              <div className='flex min-w-0 flex-col gap-2'>
                <SectionTitle
                  title={t('Response Headers')}
                  headingId={`${REQUEST_TARGET_IDS.headers}-response`}
                  count={filteredResHeaders.length}
                  action={
                    <AuditCopyButton
                      value={serializeHeaders(props.view.responseHeaders)}
                      tooltip={t('Copy All')}
                      className='max-sm:min-h-11'
                    >
                      {t('Copy All')}
                    </AuditCopyButton>
                  }
                />
                <HeaderTable rows={filteredResHeaders} searchQuery={query} />
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}

export function ToolsTab(props: {
  view: AuditViewModel
  searchQuery: string
  otherMatches: OtherSectionMatch[]
  onSelectSection: (section: AuditSectionKey) => void
  onClearSearch: () => void
  onPreviewOpen?: PreviewOpenHandler
}) {
  const { t } = useTranslation()
  const query = props.searchQuery.trim()
  const filteredDefs = useMemo<IndexedEntry<AuditToolDefinition>[]>(
    () =>
      props.view.request.tools
        .map((item, originalIndex) => ({ item, originalIndex }))
        .filter(({ item }) => matchesToolDefinition(item, query)),
    [props.view.request.tools, query]
  )
  const filteredCalls = useMemo<IndexedEntry<AuditToolCall>[]>(
    () =>
      props.view.response.toolCalls
        .map((item, originalIndex) => ({ item, originalIndex }))
        .filter(({ item }) => matchesToolCall(item, query)),
    [props.view.response.toolCalls, query]
  )

  if (query && filteredDefs.length === 0 && filteredCalls.length === 0) {
    return (
      <SearchEmptyFallback
        searchQuery={query}
        otherMatches={props.otherMatches}
        onSelectSection={props.onSelectSection}
        onClearSearch={props.onClearSearch}
      />
    )
  }

  const keyedDefs = withStableKeys(
    filteredDefs,
    ({ item: tool, originalIndex }) =>
      `def:${originalIndex}:${tool.name}:${tool.type}`
  )
  const keyedCalls = withStableKeys(
    filteredCalls,
    ({ item: call, originalIndex }) =>
      `call:${originalIndex}:${call.kind}:${call.id ?? call.name}`
  )

  return (
    <div className='flex flex-col gap-5'>
      {(keyedDefs.length > 0 || !query) && (
        <section
          id={TOOL_TARGET_IDS.definitions}
          tabIndex={-1}
          aria-labelledby={`${TOOL_TARGET_IDS.definitions}-heading`}
          className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-2.5 rounded-md focus-visible:ring-2 focus-visible:outline-none'
        >
          <SectionTitle
            title={t('Tool Definitions')}
            headingId={`${TOOL_TARGET_IDS.definitions}-heading`}
            icon={Wrench}
            count={keyedDefs.length}
          />
          {keyedDefs.length > 0 ? (
            <div className='flex flex-col gap-2.5'>
              {keyedDefs.map(({ key, item: entry }) => {
                const defTargetId = toolDefinitionTargetId(
                  'tools',
                  entry.item,
                  entry.originalIndex
                )
                return (
                  <article
                    key={key}
                    id={defTargetId}
                    tabIndex={-1}
                    aria-labelledby={`${defTargetId}-heading`}
                    className='border-border/70 focus-visible:ring-ring/50 min-w-0 scroll-mt-4 rounded-md border p-3 focus-visible:ring-2 focus-visible:outline-none'
                  >
                    <div className='mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2'>
                      <div
                        id={`${defTargetId}-heading`}
                        className='flex min-w-0 flex-wrap items-center gap-2'
                      >
                        <Badge className='font-mono text-xs'>
                          {query
                            ? renderSearchHighlights(
                                entry.item.name,
                                query,
                                `td-n-${key}`
                              )
                            : entry.item.name}
                        </Badge>
                        <Badge variant='outline' className='text-xs'>
                          {query
                            ? renderSearchHighlights(
                                entry.item.type,
                                query,
                                `td-t-${key}`
                              )
                            : entry.item.type}
                        </Badge>
                      </div>
                      <AuditCopyButton
                        value={entry.item.raw}
                        tooltip={t('Copy Raw')}
                        className='max-sm:min-h-11'
                      >
                        {t('Copy Raw')}
                      </AuditCopyButton>
                    </div>
                    {entry.item.description && (
                      <p className='text-muted-foreground mb-2.5 text-xs leading-relaxed'>
                        {query
                          ? renderSearchHighlights(
                              entry.item.description,
                              query,
                              `td-d-${key}`
                            )
                          : entry.item.description}
                      </p>
                    )}
                    <ToolDefinitionDetails
                      tool={entry.item}
                      searchQuery={query}
                    />
                  </article>
                )
              })}
            </div>
          ) : (
            <InlineEmptyNote label={t('No tools parsed')} />
          )}
        </section>
      )}

      {(keyedDefs.length > 0 || !query) &&
        (keyedCalls.length > 0 || !query) && <Separator />}

      {(keyedCalls.length > 0 || !query) && (
        <section
          id={TOOL_TARGET_IDS.calls}
          tabIndex={-1}
          aria-labelledby={`${TOOL_TARGET_IDS.calls}-heading`}
          className='focus-visible:ring-ring/50 flex scroll-mt-4 flex-col gap-2.5 rounded-md focus-visible:ring-2 focus-visible:outline-none'
        >
          <SectionTitle
            title={t('Tool Calls')}
            headingId={`${TOOL_TARGET_IDS.calls}-heading`}
            icon={Wrench}
            count={keyedCalls.length}
          />
          {keyedCalls.length > 0 ? (
            <div className='flex flex-col gap-2.5'>
              {keyedCalls.map(({ key, item: entry }) => (
                <ToolEventCard
                  key={key}
                  event={entry.item}
                  sequenceLabel={String(entry.originalIndex + 1)}
                  searchQuery={query}
                  targetId={toolCallTargetId(
                    'tools',
                    entry.item,
                    entry.originalIndex
                  )}
                  onPreviewOpen={props.onPreviewOpen}
                />
              ))}
            </div>
          ) : (
            <InlineEmptyNote label={t('No tool calls parsed')} />
          )}
        </section>
      )}
    </div>
  )
}

export function RawTab(props: {
  view: AuditViewModel
  searchQuery: string
  otherMatches: OtherSectionMatch[]
  onSelectSection: (section: AuditSectionKey) => void
  onClearSearch: () => void
  onPreviewOpen?: PreviewOpenHandler
}) {
  const { t } = useTranslation()
  const query = props.searchQuery.trim()
  const blocks = useMemo(
    () => [
      {
        id: RAW_TARGET_IDS.request,
        title: t('Raw Request'),
        titleKey: undefined,
        value: props.view.request.raw,
      },
      {
        id: RAW_TARGET_IDS.response,
        title: t('Raw Response'),
        titleKey: undefined,
        value: props.view.response.raw,
      },
      {
        id: RAW_TARGET_IDS.payload,
        title: t('Raw Audit Payload'),
        titleKey: 'Raw Audit Payload',
        value: props.view.rawPayload,
      },
    ],
    [props.view.rawPayload, props.view.request.raw, props.view.response.raw, t]
  )

  const visibleBlocks = query
    ? blocks.filter((block) => matchesSearchQuery(query, block.value))
    : blocks

  if (query && visibleBlocks.length === 0) {
    return (
      <SearchEmptyFallback
        searchQuery={query}
        otherMatches={props.otherMatches}
        onSelectSection={props.onSelectSection}
        onClearSearch={props.onClearSearch}
      />
    )
  }

  return (
    <div className='flex flex-col gap-5'>
      {visibleBlocks.map((block) => {
        const matchCount = query ? countTextMatches(block.value, query) : 0
        return (
          <TextBlock
            key={block.id}
            title={block.title}
            titleKey={block.titleKey}
            badgeLabel={
              matchCount > 0
                ? t('{{count}} matches', { count: matchCount })
                : undefined
            }
            searchQuery={query}
            value={block.value}
            targetId={block.id}
            disablePreview
            onPreviewOpen={props.onPreviewOpen}
          />
        )
      })}
    </div>
  )
}
