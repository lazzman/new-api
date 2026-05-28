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
  Bot,
  Code2,
  MessageSquare,
  MessagesSquare,
  Settings2,
  SlidersHorizontal,
  User,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { createContext } from 'react'

import type { UsageLog } from '../../../data/schema'
import { conversationTargetId } from '../../../lib/audit-dialog-utils'
import type { AuditPreviewItem } from '../../../lib/audit-preview'

export type AuditSectionKey = 'exchange' | 'request' | 'tools' | 'raw'
export type MobileToolMode = 'closed' | 'search' | 'jump'

export interface AuditNavChildItem {
  id: string
  group: string
  label: string
  description?: string
  section: AuditSectionKey
  targetId: string
}

export interface AuditNavItem {
  key: AuditSectionKey
  label: string
  icon: LucideIcon
  count?: number
  matchCount?: number
  children?: AuditNavChildItem[]
}

export interface JumpRequest {
  targetId: string
  nonce: number
}

export type AuditImagePreviewState = {
  item: AuditPreviewItem
  imageIndex: number
} | null

export type PreviewOpenHandler = (
  item: AuditPreviewItem,
  imageIndex?: number
) => void

export interface IndexedEntry<T> {
  item: T
  originalIndex: number
}

export interface OtherSectionMatch {
  key: AuditSectionKey
  label: string
  count: number
}

export interface AuditDisplayField {
  name: string
  value: string
  copyable?: boolean
  copyAriaLabel?: string
}

export interface RoleStyleConfig {
  icon: LucideIcon
  chipClassName: string
  cardClassName: string
}

export const AUDIT_SECTIONS: Array<{
  key: AuditSectionKey
  label: string
  icon: LucideIcon
}> = [
  { key: 'exchange', label: 'Conversation & Reply', icon: MessagesSquare },
  { key: 'request', label: 'Request & Metadata', icon: SlidersHorizontal },
  { key: 'tools', label: 'Tools', icon: Wrench },
  { key: 'raw', label: 'Raw Payloads', icon: Code2 },
]

export const EXCHANGE_TARGET_IDS = {
  error: 'audit-exchange-error',
  reasoning: 'audit-exchange-reasoning',
  final: 'audit-exchange-final',
  toolCalls: 'audit-exchange-tool-calls',
  usage: 'audit-exchange-usage',
  finishReasons: 'audit-exchange-finish-reasons',
  system: 'audit-exchange-system',
  messages: 'audit-exchange-messages',
} as const

export const REQUEST_TARGET_IDS = {
  routing: 'audit-request-routing',
  volume: 'audit-request-volume',
  sse: 'audit-request-sse',
  parameters: 'audit-request-parameters',
  headers: 'audit-request-headers',
} as const

export const TOOL_TARGET_IDS = {
  definitions: 'audit-tools-definitions',
  calls: 'audit-tools-calls',
} as const

export const RAW_TARGET_IDS = {
  request: 'audit-raw-request',
  response: 'audit-raw-response',
  payload: 'audit-raw-payload',
} as const

export const ROUTING_FIELD_NAMES = new Set([
  'Request ID',
  'Upstream Request ID',
  'Time',
  'Channel',
  'Cost',
  'Protocol',
  'Request Format',
  'Relay Format',
  'Endpoint',
  'Upstream URL',
  'Original Model',
  'Upstream Model',
  'Transport',
])

export const EMPTY_NAV_CHILDREN: AuditNavChildItem[] = []
export const EMPTY_AUDIT_LOGS: UsageLog[] = []

export const TRANSLATED_VALUES = new Set([
  'Stream',
  'Non-stream',
  'Unknown',
  'OpenAI Chat',
  'OpenAI Responses',
  'OpenAI Responses Compact',
  'OpenAI Completions',
  'OpenAI Embeddings',
  'OpenAI Moderations',
  'OpenAI Images',
  'OpenAI Audio Speech',
  'Claude Messages',
  'Gemini generateContent',
  'Gemini Embeddings',
  'Rerank',
])

export const FIELD_TOOLTIP_KEYS: Record<string, string> = {
  'Request Format': 'Protocol format sent by the client to the gateway.',
  'Relay Format':
    'Protocol format translated and sent to the upstream channel.',
  'Original Model': 'Model name requested by the client.',
  'Upstream Model': 'Actual model name forwarded to the upstream provider.',
  'DONE Received': 'Whether the stream terminated with a [DONE] sentinel.',
  'SSE Events': 'Total server-sent events captured from the upstream stream.',
  'Raw Audit Payload':
    'Complete JSON envelope stored for this audit log record.',
}

export const MAX_HIGHLIGHT_LENGTH = 60_000
export const MAX_PARSED_MARKDOWN_CHARS = 20_000
export const LONG_MESSAGE_CHAR_THRESHOLD = 1600
export const LONG_MESSAGE_LINE_THRESHOLD = 24
export const REASONING_CHAR_THRESHOLD = 420
export const REASONING_LINE_THRESHOLD = 8

export const AuditAnnouncerContext = createContext<(message: string) => void>(
  () => undefined
)

export function getRoleStyle(role: string): RoleStyleConfig {
  const normalized = role.trim().toLowerCase()
  if (normalized === 'system' || normalized === 'developer') {
    return {
      icon: Settings2,
      chipClassName:
        'border-violet-600/25 bg-background/95 text-violet-800 dark:border-violet-400/30 dark:text-violet-300',
      cardClassName:
        'border-violet-500/25 bg-violet-500/[0.04] dark:border-violet-400/25 dark:bg-violet-500/[0.06]',
    }
  }
  if (normalized === 'user') {
    return {
      icon: User,
      chipClassName:
        'border-sky-600/25 bg-background/95 text-sky-800 dark:border-sky-400/30 dark:text-sky-300',
      cardClassName:
        'border-sky-500/25 bg-sky-500/[0.04] dark:border-sky-400/25 dark:bg-sky-500/[0.06]',
    }
  }
  if (normalized === 'assistant' || normalized === 'model') {
    return {
      icon: Bot,
      chipClassName:
        'border-emerald-600/25 bg-background/95 text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-300',
      cardClassName:
        'border-emerald-500/25 bg-emerald-500/[0.04] dark:border-emerald-400/25 dark:bg-emerald-500/[0.06]',
    }
  }
  if (normalized === 'tool' || normalized === 'function') {
    return {
      icon: Wrench,
      chipClassName:
        'border-amber-600/30 bg-background/95 text-amber-800 dark:border-amber-400/30 dark:text-amber-300',
      cardClassName:
        'border-amber-500/30 bg-amber-500/[0.05] dark:border-amber-400/25 dark:bg-amber-500/[0.06]',
    }
  }
  return {
    icon: MessageSquare,
    chipClassName: 'border-border/80 bg-background/95 text-foreground',
    cardClassName: 'border-border/70 bg-card',
  }
}

export function conversationToolTargetId(
  prefix: string,
  itemId: string,
  originalIndex: number,
  toolIndex: number
): string {
  return `${conversationTargetId(prefix, itemId, originalIndex)}-tool-${toolIndex}`
}
