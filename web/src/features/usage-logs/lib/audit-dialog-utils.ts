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
import { formatBytes, formatNumber } from '@/lib/format'

import type {
  AuditConversationItem,
  AuditField,
  AuditToolCall,
  AuditToolDefinition,
  AuditViewModel,
  HeaderRow,
} from './audit'
import { parseStructuredPreview, type AuditPreviewImage } from './audit-preview'

export interface ToolParameterRow {
  name: string
  type: string
  required: boolean
  description: string
}

export interface CompactedPayloadResult {
  text: string
  compactedCount: number
}

export interface GatewayCurlResult {
  command: string
  truncated: boolean
}

type AuditJsonRecord = Record<string, unknown>

const SAFE_FORWARDED_CURL_HEADERS = new Set([
  'accept',
  'anthropic-beta',
  'anthropic-version',
  'content-type',
  'openai-beta',
  'openai-organization',
  'openai-project',
  'x-goog-api-client',
])

const SECRET_HEADER_PATTERNS = [
  'authorization',
  'api-key',
  'apikey',
  'cookie',
  'secret',
  'token',
]

export function escapeVisibleThinkingTags(value: string): string {
  return value.replaceAll(/<\/?think(?:ing)?\b[^>]*>/gi, (tag) =>
    tag.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  )
}

export function removeInlineImageNoise(value: string): string {
  return value
    .replaceAll(/!\[([^\]]*)]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, '')
    .replaceAll(/data:image\/[a-zA-Z0-9.+-]+;base64,[^\s)"']+/g, '')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim()
}

export function serializeHeaders(rows: HeaderRow[]): string {
  return rows.map((row) => `${row.name}: ${row.value}`).join('\n')
}

export function formatByteCountDisplay(
  bytes: number | undefined,
  locale?: string
): string {
  if (bytes == null || !Number.isFinite(bytes)) return ''
  const human = formatBytes(bytes, locale)
  if (bytes < 1000) return human
  return `${human} (${formatNumber(bytes, locale)} B)`
}

export function formatApproxBase64Bytes(
  payload: string,
  locale?: string
): string {
  const normalized = payload.replaceAll(/\s/g, '')
  let padding = 0
  if (normalized.endsWith('==')) {
    padding = 2
  } else if (normalized.endsWith('=')) {
    padding = 1
  }
  const bytes = Math.max(0, Math.floor((normalized.length * 3) / 4) - padding)
  return formatBytes(bytes, locale)
}

export function compactLargePayloadForDisplay(
  value: string,
  locale?: string
): CompactedPayloadResult {
  let compactedCount = 0
  const text = value
    .replaceAll(
      /(data:image\/[a-zA-Z0-9.+-]+;base64,)([A-Za-z0-9+/=_-]{256,})/g,
      (_match, prefix: string, payload: string) => {
        compactedCount += 1
        return `${prefix}<base64 image, ${formatApproxBase64Bytes(payload, locale)}>`
      }
    )
    .replaceAll(
      /("(?:partial_image_b64|b64_json|image_b64)"\s*:\s*")([A-Za-z0-9+/=_-]{256,})(")/g,
      (_match, before: string, payload: string, after: string) => {
        compactedCount += 1
        return `${before}<base64 image, ${formatApproxBase64Bytes(payload, locale)}>${after}`
      }
    )
    // Compact Claude source.data / Gemini inlineData.data / input_audio.data Base64 payloads (F5)
    .replaceAll(
      /("data"\s*:\s*")([A-Za-z0-9+/=_-]{256,})(")/g,
      (
        match: string,
        before: string,
        payload: string,
        after: string,
        offset: number,
        source: string
      ) => {
        const windowStart = Math.max(0, offset - 320)
        const windowEnd = Math.min(source.length, offset + match.length + 320)
        const context = source.slice(windowStart, windowEnd)
        if (
          !/(?:"(?:media_type|mimeType|mime_type)"\s*:\s*"(?:image|audio|video|application\/pdf)\/[^"]+"|"type"\s*:\s*"base64"|"(?:inlineData|inline_data|input_audio)"\s*:)/i.test(
            context
          )
        ) {
          return match
        }
        compactedCount += 1
        const kind = /image\//i.test(context) ? 'image' : 'binary'
        return `${before}<base64 ${kind}, ${formatApproxBase64Bytes(payload, locale)}>${after}`
      }
    )

  return { text, compactedCount }
}

export function formatPreviewImageSource(
  image: AuditPreviewImage,
  locale?: string
): string {
  if (!image.url.startsWith('data:image/')) return image.url

  const commaIndex = image.url.indexOf(',')
  const metadata =
    commaIndex >= 0 ? image.url.slice(5, commaIndex) : 'data:image'
  const mimeType = metadata.split(';')[0] || 'image/*'
  const payload = commaIndex >= 0 ? image.url.slice(commaIndex + 1) : ''
  const sizeLabel = metadata.includes(';base64')
    ? formatApproxBase64Bytes(payload, locale)
    : formatBytes(new TextEncoder().encode(payload).byteLength, locale)
  return `${mimeType} · ${sizeLabel}`
}

export function getDataImageExtension(dataUrl: string): string {
  const match = /^data:image\/([a-zA-Z0-9.+-]+)/.exec(dataUrl)
  const subtype = match?.[1]?.toLowerCase() ?? 'png'
  if (subtype === 'jpeg') return 'jpg'
  if (subtype === 'svg+xml') return 'svg'
  return subtype.replaceAll(/[^a-z0-9]/g, '') || 'png'
}

export function createObjectUrlFromDataImage(value: string): string {
  const commaIndex = value.indexOf(',')
  if (commaIndex < 0) throw new Error('Invalid data image')

  const metadata = value.slice(5, commaIndex)
  const payload = value.slice(commaIndex + 1).replaceAll(/\s/g, '')
  const mimeType = metadata.split(';')[0] || 'image/*'
  const bytes = metadata.includes(';base64')
    ? base64ToBytes(payload)
    : new TextEncoder().encode(decodeURIComponent(payload))
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)

  return URL.createObjectURL(new Blob([buffer], { type: mimeType }))
}

function base64ToBytes(value: string): Uint8Array {
  const normalized = value
    .replaceAll('-', '+')
    .replaceAll('_', '/')
    .replaceAll(/\s/g, '')
  const remainder = normalized.length % 4
  const padded =
    remainder === 0 ? normalized : normalized + '='.repeat(4 - remainder)
  const binary = window.atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

export function buildGatewayCurl(view: AuditViewModel): GatewayCurlResult {
  const endpoint = view.payload.source?.endpoint?.trim()
  const url = buildGatewayCurlUrl(endpoint)
  const truncated = Boolean(view.payload.request?.truncated)
  if (!url) return { command: '', truncated }

  const lines = [
    `curl -X POST ${shellQuote(url)} \\`,
    ...buildGatewayCurlHeaders(view).map(
      (header) => `  -H ${shellQuote(header)} \\`
    ),
  ]

  if (view.request.raw) {
    lines.push(`  --data-raw ${shellQuote(view.request.raw)}`)
  } else {
    const lastIndex = lines.length - 1
    lines[lastIndex] = lines[lastIndex].replace(/ \\$/, '')
  }

  return { command: lines.join('\n'), truncated }
}

function buildGatewayCurlUrl(endpoint?: string): string {
  if (!endpoint) return ''
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://your-gateway.example.com'

  try {
    const endpointPath = /^https?:\/\//i.test(endpoint)
      ? new URL(endpoint).pathname + new URL(endpoint).search
      : endpoint
    const normalizedEndpoint = endpointPath.startsWith('/')
      ? endpointPath
      : `/${endpointPath}`
    return new URL(normalizedEndpoint, origin).toString()
  } catch {
    return ''
  }
}

function buildGatewayCurlHeaders(view: AuditViewModel): string[] {
  const endpoint = view.payload.source?.endpoint?.toLowerCase() ?? ''
  const sourceText = [
    view.protocol,
    view.payload.source?.request_format,
    view.payload.source?.relay_format,
    endpoint,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  const headerMap = new Map<string, string>()
  const observedContentType = view.requestHeaders.find(
    (row) =>
      row.name.trim().toLowerCase() === 'content-type' && row.value.trim()
  )
  if (observedContentType) {
    headerMap.set(
      'content-type',
      `${observedContentType.name}: ${observedContentType.value}`
    )
  } else if (
    !view.request.raw ||
    view.request.raw.trimStart().startsWith('{') ||
    view.request.raw.trimStart().startsWith('[')
  ) {
    headerMap.set('content-type', 'Content-Type: application/json')
  }

  if (
    sourceText.includes('claude') ||
    sourceText.includes('anthropic') ||
    endpoint.includes('/v1/messages')
  ) {
    headerMap.set('x-api-key', 'x-api-key: <YOUR_API_KEY>')
    headerMap.set('anthropic-version', 'anthropic-version: 2023-06-01')
  } else if (
    sourceText.includes('gemini') ||
    endpoint.includes('/v1beta/models') ||
    (endpoint.includes('/v1/models/') && endpoint.includes(':generatecontent'))
  ) {
    headerMap.set('x-goog-api-key', 'x-goog-api-key: <YOUR_API_KEY>')
  } else {
    headerMap.set('authorization', 'Authorization: Bearer <YOUR_API_KEY>')
  }

  for (const row of view.requestHeaders) {
    const lower = row.name.trim().toLowerCase()
    if (!lower || !row.value.trim()) continue
    if (SECRET_HEADER_PATTERNS.some((pattern) => lower.includes(pattern))) {
      continue
    }
    if (SAFE_FORWARDED_CURL_HEADERS.has(lower)) {
      headerMap.set(lower, `${row.name}: ${row.value}`)
    }
  }

  return [...headerMap.values()]
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`
}

export function parseToolDefinition(raw: string): AuditJsonRecord | undefined {
  const preview = parseStructuredPreview(raw)
  return isAuditJsonRecord(preview.value) ? preview.value : undefined
}

export function extractToolParameterRows(
  tool: AuditJsonRecord
): ToolParameterRow[] {
  const schema = findToolInputSchema(tool)
  if (!schema) return []

  const properties = isAuditJsonRecord(schema.properties)
    ? schema.properties
    : undefined
  if (!properties) return []

  const required = new Set(
    Array.isArray(schema.required)
      ? schema.required.filter(
          (item): item is string => typeof item === 'string'
        )
      : []
  )

  return Object.entries(properties).map(([name, property]) => {
    const record = isAuditJsonRecord(property) ? property : {}
    return {
      name,
      type: formatSchemaType(record),
      required: required.has(name),
      description: formatSchemaDescription(record),
    }
  })
}

export function extractToolConfigRows(tool: AuditJsonRecord): AuditField[] {
  const skipped = new Set([
    'description',
    'function',
    'inputSchema',
    'input_schema',
    'json_schema',
    'name',
    'parameters',
    'schema',
    'type',
  ])

  return Object.entries(tool)
    .filter(([key, value]) => !skipped.has(key) && value !== undefined)
    .map(([name, value]) => ({ name, value: formatToolConfigValue(value) }))
}

function findToolInputSchema(
  tool: AuditJsonRecord
): AuditJsonRecord | undefined {
  const nested = isAuditJsonRecord(tool.function) ? tool.function : tool
  const candidates = [
    nested.parameters,
    nested.input_schema,
    nested.inputSchema,
    nested.schema,
    tool.parameters,
    tool.input_schema,
    tool.inputSchema,
    tool.schema,
    isAuditJsonRecord(tool.json_schema) ? tool.json_schema.schema : undefined,
  ]
  return candidates.find(isAuditJsonRecord)
}

function formatSchemaType(schema: AuditJsonRecord): string {
  if (Array.isArray(schema.type)) return schema.type.join(' | ')
  if (typeof schema.type === 'string') {
    if (schema.type === 'array' && isAuditJsonRecord(schema.items)) {
      return `array<${formatSchemaType(schema.items)}>`
    }
    return schema.type
  }
  for (const key of ['anyOf', 'oneOf', 'allOf']) {
    const variants = schema[key]
    if (Array.isArray(variants)) {
      const types = variants
        .filter(isAuditJsonRecord)
        .map((item) => formatSchemaType(item))
        .filter(Boolean)
      if (types.length > 0) return types.join(' | ')
    }
  }
  if (schema.enum !== undefined) return 'enum'
  if (schema.const !== undefined) return 'const'
  return 'value'
}

function formatSchemaDescription(schema: AuditJsonRecord): string {
  const parts: string[] = []
  if (typeof schema.description === 'string') parts.push(schema.description)
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    parts.push(`enum: ${schema.enum.map(formatToolConfigValue).join(', ')}`)
  }
  if (schema.default !== undefined) {
    parts.push(`default: ${formatToolConfigValue(schema.default)}`)
  }
  return parts.join(' ')
}

function formatToolConfigValue(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function isAuditJsonRecord(value: unknown): value is AuditJsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function withStableKeys<T>(
  items: T[],
  getBaseKey: (item: T) => string
): Array<{ key: string; item: T; order: number }> {
  const counts = new Map<string, number>()
  return items.map((item, order) => {
    const base = getBaseKey(item) || 'item'
    const seen = (counts.get(base) ?? 0) + 1
    counts.set(base, seen)
    return {
      key: seen === 1 ? base : `${base}#${seen}`,
      item,
      order,
    }
  })
}

export function sanitizeDomId(value: string): string {
  const normalized = value
    .replaceAll(/[^a-zA-Z0-9_-]+/g, '-')
    .replaceAll(/^-|-$/g, '')
  return normalized || 'item'
}

export function conversationTargetId(
  prefix: string,
  itemId: string,
  index: number
): string {
  return `audit-conversation-${prefix}-${sanitizeDomId(itemId)}-${index}`
}

export function toolDefinitionTargetId(
  prefix: string,
  tool: AuditToolDefinition,
  index: number
): string {
  return `audit-${prefix}-definition-${sanitizeDomId(tool.name || tool.type)}-${index}`
}

export function toolCallTargetId(
  prefix: string,
  call: AuditToolCall,
  index: number
): string {
  return `audit-${prefix}-call-${sanitizeDomId(call.id || call.name || call.type)}-${index}`
}

export function matchesSearchQuery(
  query: string,
  ...candidates: Array<string | undefined | null>
): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return candidates.some(
    (candidate) =>
      typeof candidate === 'string' && candidate.toLowerCase().includes(needle)
  )
}

export function matchesConversationItem(
  item: AuditConversationItem,
  query: string
): boolean {
  if (!query.trim()) return true
  if (matchesSearchQuery(query, item.role, item.title, item.raw)) return true
  return item.parts.some((part) =>
    matchesSearchQuery(
      query,
      part.type,
      part.text,
      part.toolCall?.name,
      part.toolCall?.id,
      part.toolCall?.input,
      part.toolCall?.output,
      part.toolCall?.summary
    )
  )
}

export function matchesToolDefinition(
  tool: AuditToolDefinition,
  query: string
): boolean {
  return matchesSearchQuery(
    query,
    tool.name,
    tool.type,
    tool.description,
    tool.raw
  )
}

export function countTextMatches(value: string, query: string): number {
  const needle = query.trim().toLowerCase()
  if (!needle || !value) return 0
  const haystack = value.toLowerCase()
  let count = 0
  let offset = 0
  while (offset < haystack.length) {
    const idx = haystack.indexOf(needle, offset)
    if (idx === -1) break
    count += 1
    offset = idx + needle.length
  }
  return count
}

export interface TextMatchSnippet {
  lineNumber: number
  offset: number
  snippet: string
}

export interface PayloadContextLine {
  lineNumber: number
  text: string
  isTarget: boolean
}

export interface PayloadContextWindow {
  lines: PayloadContextLine[]
  totalLines: number
}

export function extractLineContextWindow(
  value: string,
  targetLine: number,
  targetOffset?: number,
  radius = 2,
  maxLineChars = 220
): PayloadContextWindow {
  if (!value) return { lines: [], totalLines: 0 }
  const allLines = value.split('\n')
  const totalLines = allLines.length
  const clampedTarget = Math.min(Math.max(1, targetLine), totalLines)
  const startLine = Math.max(1, clampedTarget - radius)
  const endLine = Math.min(totalLines, clampedTarget + radius)

  let targetColumnOffset: number | undefined
  if (typeof targetOffset === 'number' && targetOffset >= 0) {
    const lineStart = value.lastIndexOf('\n', targetOffset) + 1
    targetColumnOffset = Math.max(0, targetOffset - lineStart)
  }

  const lines: PayloadContextLine[] = []
  for (let lineNum = startLine; lineNum <= endLine; lineNum += 1) {
    const rawLine = allLines[lineNum - 1] ?? ''
    const isTarget = lineNum === clampedTarget
    let text = rawLine
    if (rawLine.length > maxLineChars) {
      if (isTarget && targetColumnOffset !== undefined) {
        const half = Math.floor(maxLineChars / 2)
        const sliceStart = Math.max(0, targetColumnOffset - half)
        const sliceEnd = Math.min(rawLine.length, sliceStart + maxLineChars)
        const prefix = sliceStart > 0 ? '…' : ''
        const suffix = sliceEnd < rawLine.length ? '…' : ''
        text = `${prefix}${rawLine.slice(sliceStart, sliceEnd)}${suffix}`
      } else {
        text = `${rawLine.slice(0, maxLineChars)}…`
      }
    }
    lines.push({ lineNumber: lineNum, text, isTarget })
  }

  return { lines, totalLines }
}

export function findTextMatchSnippets(
  value: string,
  query: string,
  limit = 25
): TextMatchSnippet[] {
  const needle = query.trim().toLowerCase()
  if (!needle || !value || limit <= 0) return []
  const haystack = value.toLowerCase()
  const results: TextMatchSnippet[] = []
  let offset = 0
  let lineNumber = 1
  let lastScannedOffset = 0

  while (offset < haystack.length && results.length < limit) {
    const idx = haystack.indexOf(needle, offset)
    if (idx === -1) break
    for (let i = lastScannedOffset; i < idx; i += 1) {
      if (value.charCodeAt(i) === 10) lineNumber += 1
    }
    lastScannedOffset = idx

    const lineStart = value.lastIndexOf('\n', idx) + 1
    const nextNewline = value.indexOf('\n', idx + needle.length)
    const lineEnd = nextNewline === -1 ? value.length : nextNewline
    const snippetStart = Math.max(lineStart, idx - 48)
    const snippetEnd = Math.min(lineEnd, idx + needle.length + 72)
    const prefix = snippetStart > lineStart ? '…' : ''
    const suffix = snippetEnd < lineEnd ? '…' : ''
    results.push({
      lineNumber,
      offset: idx,
      snippet: `${prefix}${value.slice(snippetStart, snippetEnd).trim()}${suffix}`,
    })
    offset = idx + needle.length
  }
  return results
}

export function extractConversationCopyText(
  item: AuditConversationItem
): string {
  const partsText = item.parts
    .map((part) => {
      if (part.toolCall) {
        const body =
          part.toolCall.kind === 'result'
            ? (part.toolCall.output ?? part.toolCall.raw)
            : part.toolCall.input || part.toolCall.raw
        return `${part.toolCall.name || part.toolCall.type}: ${body}`
      }
      return part.text
    })
    .filter((segment) => segment.trim().length > 0)
    .join('\n\n')
  return partsText || item.raw || ''
}

export function matchesToolCall(call: AuditToolCall, query: string): boolean {
  return matchesSearchQuery(
    query,
    call.name,
    call.id,
    call.type,
    call.summary,
    call.input,
    call.output,
    call.raw
  )
}
