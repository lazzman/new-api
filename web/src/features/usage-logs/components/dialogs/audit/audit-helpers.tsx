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
import type { ReactNode } from 'react'

import { formatTimestampToDate } from '@/lib/format'

import type {
  AuditContentPart,
  AuditConversationItem,
  AuditViewModel,
} from '../../../lib/audit'
import {
  conversationTargetId,
  countTextMatches,
  matchesConversationItem,
  matchesSearchQuery,
  matchesToolCall,
  matchesToolDefinition,
  toolCallTargetId,
  toolDefinitionTargetId,
} from '../../../lib/audit-dialog-utils'
import {
  detectImagePreviews,
  summarizeAuditText,
  type AuditPreviewItem,
} from '../../../lib/audit-preview'
import {
  AUDIT_SECTIONS,
  EXCHANGE_TARGET_IDS,
  MAX_HIGHLIGHT_LENGTH,
  RAW_TARGET_IDS,
  REQUEST_TARGET_IDS,
  ROUTING_FIELD_NAMES,
  conversationToolTargetId,
  type AuditDisplayField,
  type AuditNavChildItem,
  type AuditNavItem,
  type IndexedEntry,
} from './types'

const JSON_TOKEN_REGEX =
  /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(?:\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g

export function renderSearchHighlights(
  text: string,
  searchQuery: string,
  keyPrefix: string
): ReactNode {
  const needle = searchQuery.trim()
  if (!needle || !text || text.length > MAX_HIGHLIGHT_LENGTH) return text

  const lowerText = text.toLowerCase()
  const lowerNeedle = needle.toLowerCase()
  if (!lowerText.includes(lowerNeedle)) return text

  const nodes: ReactNode[] = []
  let offset = 0
  let matchIndex = 0
  while (offset < text.length) {
    const found = lowerText.indexOf(lowerNeedle, offset)
    if (found === -1) {
      nodes.push(text.slice(offset))
      break
    }
    if (found > offset) {
      nodes.push(text.slice(offset, found))
    }
    matchIndex += 1
    nodes.push(
      <mark
        key={`${keyPrefix}-m-${matchIndex}-${found}`}
        className='text-foreground rounded-xs bg-amber-200/80 px-0.5 dark:bg-amber-500/35'
      >
        {text.slice(found, found + needle.length)}
      </mark>
    )
    offset = found + needle.length
  }
  return nodes
}

export function renderHighlightedJson(
  text: string,
  searchQuery = ''
): ReactNode {
  const trimmed = text.trim()
  const query = searchQuery.trim()
  if (
    text.length > MAX_HIGHLIGHT_LENGTH ||
    !(trimmed.startsWith('{') || trimmed.startsWith('['))
  ) {
    return query ? renderSearchHighlights(text, query, 'plain') : text
  }

  const nodes: ReactNode[] = []
  JSON_TOKEN_REGEX.lastIndex = 0
  let lastIndex = 0
  let tokenCounter = 0

  for (const match of text.matchAll(JSON_TOKEN_REGEX)) {
    const start = match.index ?? 0
    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start))
    }
    const token = match[0]
    let tokenClassName = 'text-amber-800 dark:text-amber-300'
    if (token.startsWith('"')) {
      tokenClassName = token.endsWith(':')
        ? 'text-sky-800 dark:text-sky-300 font-medium'
        : 'text-emerald-800 dark:text-emerald-300'
    } else if (token === 'true' || token === 'false' || token === 'null') {
      tokenClassName = 'text-violet-800 dark:text-violet-300'
    }
    tokenCounter += 1
    nodes.push(
      <span key={`tok-${tokenCounter}-${start}`} className={tokenClassName}>
        {query
          ? renderSearchHighlights(token, query, `tok-${tokenCounter}`)
          : token}
      </span>
    )
    lastIndex = start + token.length
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }
  return nodes.length > 0 ? nodes : text
}

export function isImagePartType(type: string): boolean {
  const normalized = type.toLowerCase()
  return (
    normalized.includes('image') ||
    normalized.includes('input_image') ||
    normalized.includes('image_url')
  )
}

export function buildImagePartPreviewItem(
  part: AuditContentPart
): AuditPreviewItem | undefined {
  if (!isImagePartType(part.type)) return undefined

  const images = detectImagePreviews(part.text)
  if (images.length === 0) return undefined

  return {
    id: `image-${part.type}`,
    kind: 'image',
    label: 'Image Preview',
    images,
  }
}

export function isPlainTextPartType(type: string): boolean {
  return type === 'text' || type === 'input_text' || type === 'output_text'
}

export function contentPartStructuredTitle(
  type: string,
  t: (key: string) => string
): string | undefined {
  const normalized = type.toLowerCase()
  if (
    normalized.includes('tool_result') ||
    normalized.includes('function_call_output')
  ) {
    return t('Structured Result')
  }
  if (
    normalized.includes('tool_use') ||
    normalized.includes('tool_call') ||
    normalized.includes('function_call')
  ) {
    return t('Structured Arguments')
  }
  return undefined
}

export function matchesSseSummary(
  view: AuditViewModel,
  query: string,
  t: (key: string) => string
): boolean {
  const sse = view.response.sse
  if (!sse) return false
  if (!query.trim()) return true
  if (
    matchesSearchQuery(
      query,
      'SSE Event Summary',
      t('SSE Event Summary'),
      'DONE Received',
      t('DONE Received'),
      String(sse.eventCount),
      String(sse.jsonEventCount)
    )
  ) {
    return true
  }
  return sse.eventTypes.some((row) =>
    matchesSearchQuery(query, row.name, row.value)
  )
}

export function filterExchangeData(
  view: AuditViewModel,
  searchQuery: string,
  t: (key: string) => string
) {
  const query = searchQuery.trim()
  const systemEntries: IndexedEntry<AuditConversationItem>[] =
    view.request.system
      .map((item, originalIndex) => ({ item, originalIndex }))
      .filter(({ item }) => matchesConversationItem(item, query))

  const messageEntries: IndexedEntry<AuditConversationItem>[] =
    view.request.messages
      .map((item, originalIndex) => ({ item, originalIndex }))
      .filter(({ item }) => matchesConversationItem(item, query))

  const reasoningParts = view.response.reasoning.filter((part) =>
    matchesSearchQuery(query, part.type, part.text)
  )

  const usageRows = view.response.usage.filter((row) =>
    matchesSearchQuery(query, row.name, row.value)
  )

  const finishRows = view.response.finishReasons
    .map((reason, index) => ({
      name: `${t('Reason')} ${index + 1}`,
      value: reason,
    }))
    .filter((row) => matchesSearchQuery(query, row.name, row.value))

  const responseError = view.response.error
  const showError = Boolean(
    responseError &&
    matchesSearchQuery(
      query,
      'Upstream Error',
      t('Upstream Error'),
      responseError.message,
      responseError.type,
      responseError.code,
      responseError.status,
      responseError.param
    )
  )

  const showFinalReply = Boolean(
    view.response.text && matchesSearchQuery(query, view.response.text)
  )
  const responseToolCalls = view.response.toolCalls
    .map((item, originalIndex) => ({ item, originalIndex }))
    .filter(({ item }) => matchesToolCall(item, query))

  const hasAnyMatch =
    showError ||
    reasoningParts.length > 0 ||
    showFinalReply ||
    responseToolCalls.length > 0 ||
    usageRows.length > 0 ||
    finishRows.length > 0 ||
    systemEntries.length > 0 ||
    messageEntries.length > 0

  return {
    systemEntries,
    messageEntries,
    reasoningParts,
    responseToolCalls,
    usageRows,
    finishRows,
    showError,
    showFinalReply,
    hasAnyMatch,
  }
}

const COPYABLE_ROUTING_FIELDS = new Set([
  'Endpoint',
  'Upstream URL',
  'Original Model',
  'Upstream Model',
])

export function buildRoutingFields(
  view: AuditViewModel,
  requestId: string | undefined,
  createdAt: number | undefined,
  t: (key: string, params?: Record<string, string | number>) => string,
  channelLabel?: string,
  costLabel?: string,
  upstreamRequestId?: string
): AuditDisplayField[] {
  const rows: AuditDisplayField[] = []
  if (requestId) {
    rows.push({
      name: 'Request ID',
      value: requestId,
      copyable: true,
      copyAriaLabel: t('Copy Request ID'),
    })
  }
  if (upstreamRequestId) {
    rows.push({
      name: 'Upstream Request ID',
      value: upstreamRequestId,
      copyable: true,
      copyAriaLabel: t('Copy {{field}}', { field: t('Upstream Request ID') }),
    })
  }
  if (createdAt && createdAt > 0) {
    rows.push({
      name: 'Time',
      value: formatTimestampToDate(createdAt),
    })
  }
  if (channelLabel) {
    rows.push({
      name: 'Channel',
      value: channelLabel,
    })
  }
  if (costLabel) {
    rows.push({
      name: 'Cost',
      value: costLabel,
    })
  }
  for (const row of view.overview) {
    if (ROUTING_FIELD_NAMES.has(row.name)) {
      const copyable = COPYABLE_ROUTING_FIELDS.has(row.name)
      rows.push({
        ...row,
        copyable,
        copyAriaLabel: copyable
          ? t('Copy {{field}}', { field: t(row.name) })
          : undefined,
      })
    }
  }
  return rows
}

function buildConversationNavChildrenForItem(
  item: AuditConversationItem,
  originalIndex: number,
  prefix: string,
  group: string,
  t: (key: string, params?: Record<string, string | number>) => string
): AuditNavChildItem[] {
  const standaloneToolEvent =
    item.parts.length === 1 ? item.parts[0]?.toolCall : undefined

  if (standaloneToolEvent) {
    const toolEvent = standaloneToolEvent
    const isResult = toolEvent.kind === 'result'
    const fallbackDescription = isResult
      ? (toolEvent.output ?? toolEvent.raw)
      : toolEvent.input || toolEvent.id || toolEvent.raw
    const toolName = toolEvent.name || toolEvent.type || t('Unnamed Tool')

    return [
      {
        id: `conversation-${prefix}-${item.id}-${originalIndex}`,
        group,
        label: isResult
          ? t('#{{sequence}} Tool Result: {{tool}}', {
              sequence: originalIndex + 1,
              tool: toolName,
            })
          : t('#{{sequence}} Tool Call: {{tool}}', {
              sequence: originalIndex + 1,
              tool: toolName,
            }),
        description: summarizeAuditText(
          toolEvent.summary || fallbackDescription
        ),
        section: 'exchange',
        targetId: conversationTargetId(prefix, item.id, originalIndex),
      },
    ]
  }

  const text = item.parts
    .filter((part) => !part.toolCall)
    .map((part) => part.text)
    .join(' ')
  const results: AuditNavChildItem[] = [
    {
      id: `conversation-${prefix}-${item.id}-${originalIndex}`,
      group,
      label: `#${originalIndex + 1} ${item.role}`,
      description: summarizeAuditText(text || item.raw),
      section: 'exchange',
      targetId: conversationTargetId(prefix, item.id, originalIndex),
    },
  ]

  let toolIndex = 0
  for (const part of item.parts) {
    if (!part.toolCall) continue
    const toolEvent = part.toolCall
    const isResult = toolEvent.kind === 'result'
    const toolName = toolEvent.name || toolEvent.type || t('Unnamed Tool')
    const fallbackDescription = isResult
      ? (toolEvent.output ?? toolEvent.raw)
      : toolEvent.input || toolEvent.id || toolEvent.raw
    const seqLabel = `${originalIndex + 1}.${toolIndex + 1}`
    results.push({
      id: `conversation-${prefix}-${item.id}-${originalIndex}-tool-${toolIndex}`,
      group,
      label: isResult
        ? t('#{{sequence}} Tool Result: {{tool}}', {
            sequence: seqLabel,
            tool: toolName,
          })
        : t('#{{sequence}} Tool Call: {{tool}}', {
            sequence: seqLabel,
            tool: toolName,
          }),
      description: summarizeAuditText(toolEvent.summary || fallbackDescription),
      section: 'exchange',
      targetId: conversationToolTargetId(
        prefix,
        item.id,
        originalIndex,
        toolIndex
      ),
    })
    toolIndex += 1
  }

  return results
}

export function buildAuditNavItems(
  view: AuditViewModel,
  searchQuery: string,
  t: (key: string, params?: Record<string, string | number>) => string,
  requestId?: string,
  createdAt?: number,
  channelLabel?: string,
  costLabel?: string,
  upstreamRequestId?: string
): AuditNavItem[] {
  const query = searchQuery.trim()
  const filteredExchange = filterExchangeData(view, query, t)

  const exchangeChildren: AuditNavChildItem[] = []
  if (filteredExchange.showError && view.response.error) {
    exchangeChildren.push({
      id: 'exchange-error',
      group: t('Response'),
      label: t('Upstream Error'),
      description: summarizeAuditText(view.response.error.message),
      section: 'exchange',
      targetId: EXCHANGE_TARGET_IDS.error,
    })
  }
  if (filteredExchange.reasoningParts.length > 0) {
    exchangeChildren.push({
      id: 'exchange-reasoning',
      group: t('Response'),
      label: t('Reasoning / Thinking'),
      section: 'exchange',
      targetId: EXCHANGE_TARGET_IDS.reasoning,
    })
  }
  if (filteredExchange.showFinalReply) {
    exchangeChildren.push({
      id: 'exchange-final',
      group: t('Response'),
      label: t('Final Reply'),
      description: summarizeAuditText(view.response.text),
      section: 'exchange',
      targetId: EXCHANGE_TARGET_IDS.final,
    })
  }
  if (filteredExchange.responseToolCalls.length > 0) {
    exchangeChildren.push({
      id: 'exchange-tool-calls',
      group: t('Response'),
      label: t('Tool Calls'),
      description: t('{{count}} tool events recorded in this response', {
        count: filteredExchange.responseToolCalls.length,
      }),
      section: 'exchange',
      targetId: EXCHANGE_TARGET_IDS.toolCalls,
    })
  }
  if (
    filteredExchange.usageRows.length > 0 ||
    filteredExchange.finishRows.length > 0
  ) {
    exchangeChildren.push({
      id: 'exchange-usage',
      group: t('Response'),
      label: t('Usage'),
      section: 'exchange',
      targetId: EXCHANGE_TARGET_IDS.usage,
    })
  }
  for (const entry of filteredExchange.systemEntries) {
    exchangeChildren.push(
      ...buildConversationNavChildrenForItem(
        entry.item,
        entry.originalIndex,
        'system',
        t('System'),
        t
      )
    )
  }
  for (const entry of filteredExchange.messageEntries) {
    exchangeChildren.push(
      ...buildConversationNavChildrenForItem(
        entry.item,
        entry.originalIndex,
        'message',
        t('Messages'),
        t
      )
    )
  }

  const allRoutingRows = buildRoutingFields(
    view,
    requestId,
    createdAt,
    t,
    channelLabel,
    costLabel,
    upstreamRequestId
  )
  const routingMatches = allRoutingRows.filter((r) =>
    matchesSearchQuery(query, r.name, t(r.name), r.value)
  ).length
  const volumeMatches = view.overview.filter(
    (r) =>
      !ROUTING_FIELD_NAMES.has(r.name) &&
      matchesSearchQuery(query, r.name, t(r.name), r.value)
  ).length
  const showSse = matchesSseSummary(view, query, t)
  const paramMatches = view.request.parameters.filter((r) =>
    matchesSearchQuery(query, r.name, r.value)
  ).length
  const headerMatches =
    view.requestHeaders.filter((r) =>
      matchesSearchQuery(query, r.name, r.value)
    ).length +
    view.responseHeaders.filter((r) =>
      matchesSearchQuery(query, r.name, r.value)
    ).length

  const requestChildren: AuditNavChildItem[] = []
  if (routingMatches > 0) {
    requestChildren.push({
      id: 'request-routing',
      group: t('Request & Metadata'),
      label: t('Protocol & Routing'),
      section: 'request',
      targetId: REQUEST_TARGET_IDS.routing,
    })
  }
  if (volumeMatches > 0) {
    requestChildren.push({
      id: 'request-volume',
      group: t('Request & Metadata'),
      label: t('Payload & Volume'),
      section: 'request',
      targetId: REQUEST_TARGET_IDS.volume,
    })
  }
  if (showSse) {
    requestChildren.push({
      id: 'request-sse',
      group: t('Request & Metadata'),
      label: t('SSE Event Summary'),
      section: 'request',
      targetId: REQUEST_TARGET_IDS.sse,
    })
  }
  if (paramMatches > 0) {
    requestChildren.push({
      id: 'request-parameters',
      group: t('Request & Metadata'),
      label: t('Request Parameters'),
      section: 'request',
      targetId: REQUEST_TARGET_IDS.parameters,
    })
  }
  if (headerMatches > 0) {
    requestChildren.push({
      id: 'request-headers',
      group: t('Request & Metadata'),
      label: t('Headers'),
      section: 'request',
      targetId: REQUEST_TARGET_IDS.headers,
    })
  }

  const toolsChildren: AuditNavChildItem[] = []
  for (const [originalIndex, tool] of view.request.tools.entries()) {
    if (!matchesToolDefinition(tool, query)) continue
    toolsChildren.push({
      id: `tools-def-${originalIndex}`,
      group: t('Definitions'),
      label: t('Definition: {{tool}}', { tool: tool.name }),
      description: summarizeAuditText(tool.description || tool.type),
      section: 'tools',
      targetId: toolDefinitionTargetId('tools', tool, originalIndex),
    })
  }
  for (const [originalIndex, call] of view.response.toolCalls.entries()) {
    if (!matchesToolCall(call, query)) continue
    const isResult = call.kind === 'result'
    const fallbackDesc = isResult
      ? (call.output ?? call.raw)
      : call.input || call.id || call.raw
    const toolName = call.name || call.type || t('Unnamed Tool')
    toolsChildren.push({
      id: `tools-call-${originalIndex}`,
      group: t('Calls'),
      label: isResult
        ? t('#{{sequence}} Tool Result: {{tool}}', {
            sequence: originalIndex + 1,
            tool: toolName,
          })
        : t('#{{sequence}} Tool Call: {{tool}}', {
            sequence: originalIndex + 1,
            tool: toolName,
          }),
      description: summarizeAuditText(call.summary || fallbackDesc),
      section: 'tools',
      targetId: toolCallTargetId('tools', call, originalIndex),
    })
  }

  const rawDefinitions: Array<{
    id: string
    label: string
    targetId: string
    value: string
  }> = [
    {
      id: 'raw-request',
      label: t('Raw Request'),
      targetId: RAW_TARGET_IDS.request,
      value: view.request.raw,
    },
    {
      id: 'raw-response',
      label: t('Raw Response'),
      targetId: RAW_TARGET_IDS.response,
      value: view.response.raw,
    },
    {
      id: 'raw-payload',
      label: t('Raw Audit Payload'),
      targetId: RAW_TARGET_IDS.payload,
      value: view.rawPayload,
    },
  ]

  const rawChildren: AuditNavChildItem[] = rawDefinitions
    .filter(
      (entry) =>
        Boolean(entry.value) &&
        (!query || matchesSearchQuery(query, entry.value))
    )
    .map((entry) => ({
      id: entry.id,
      group: t('Raw Payloads'),
      label: entry.label,
      section: 'raw',
      targetId: entry.targetId,
    }))

  const requestMatchedItemCount =
    routingMatches +
    volumeMatches +
    (showSse ? 1 : 0) +
    paramMatches +
    headerMatches
  const rawMatchTotalCount = query
    ? rawDefinitions.reduce(
        (sum, entry) =>
          entry.value ? sum + countTextMatches(entry.value, query) : sum,
        0
      )
    : rawChildren.length

  // Search mode reports total matched items/occurrences consistently across all 4 sections (F16)
  return AUDIT_SECTIONS.map((section) => {
    if (section.key === 'exchange') {
      return {
        ...section,
        count: exchangeChildren.length,
        matchCount: query ? exchangeChildren.length : undefined,
        children: exchangeChildren,
      }
    }
    if (section.key === 'request') {
      return {
        ...section,
        count: requestChildren.length,
        matchCount: query ? requestMatchedItemCount : undefined,
        children: requestChildren,
      }
    }
    if (section.key === 'tools') {
      return {
        ...section,
        count: toolsChildren.length,
        matchCount: query ? toolsChildren.length : undefined,
        children: toolsChildren,
      }
    }
    return {
      ...section,
      count: rawChildren.length,
      matchCount: query ? rawMatchTotalCount : undefined,
      children: rawChildren,
    }
  })
}
