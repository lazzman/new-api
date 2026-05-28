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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vitest'

import en from '@/i18n/locales/en.json'
import zh from '@/i18n/locales/zh.json'

import * as usageLogsApi from '../../api'
import type { UsageLog } from '../../data/schema'
import { buildAuditViewModel } from '../../lib/audit'
import {
  buildGatewayCurl,
  compactLargePayloadForDisplay,
  createObjectUrlFromDataImage,
  extractLineContextWindow,
  findTextMatchSnippets,
  formatPreviewImageSource,
} from '../../lib/audit-dialog-utils'
import { detectImagePreviews } from '../../lib/audit-preview'
import type { LogAuditDetail, LogAuditPayload } from '../../types'
import { AuditDialog, type AuditDialogProps } from '../dialogs/audit-dialog'

vi.mock('@/components/ai-elements/response', () => ({
  Response: ({ children }: { children: string }) => <div>{children}</div>,
}))

vi.hoisted(() => {
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  })
})

afterAll(() => {
  vi.unstubAllGlobals()
})

function makeLog(overrides: Partial<UsageLog> = {}): UsageLog {
  return {
    id: 101,
    log_id: 101,
    user_id: 1,
    created_at: 1735100000,
    type: 2,
    content: '',
    username: 'tester',
    token_name: 'default',
    model_name: 'gpt-4o',
    quota: 5000,
    prompt_tokens: 120,
    completion_tokens: 45,
    use_time: 2,
    is_stream: false,
    channel: 1,
    channel_name: 'OpenAI',
    token_id: 1,
    group: 'default',
    ip: '',
    other: '{}',
    request_id: 'req-audit-101',
    upstream_request_id: '',
    has_audit: true,
    ...overrides,
  }
}

function makeRichAuditPayload(
  overrides: Partial<LogAuditPayload> = {}
): LogAuditPayload {
  const bigBase64 = 'A'.repeat(320)
  return {
    version: 1,
    source: {
      protocol: 'openai_chat',
      request_format: 'openai',
      relay_format: 'openai',
      endpoint: '/v1/chat/completions',
      original_model: 'gpt-4o',
      upstream_model: 'gpt-4o-2024-11-20',
      stream: false,
    },
    request: {
      bytes: 2048,
      truncated: true,
      headers: {
        Authorization: ['Bearer sk-secret-should-strip'],
        'openai-beta': ['assistants=v2'],
      },
      raw: JSON.stringify({
        model: 'gpt-4o',
        temperature: 0.2,
        messages: [
          { role: 'system', content: 'You are a helpful weather assistant.' },
          {
            role: 'user',
            content: JSON.stringify({
              note: 'Inspect Tokyo weather',
              image_b64: bigBase64,
            }),
          },
          {
            role: 'assistant',
            content: 'Let me check two cities in parallel.',
            tool_calls: [
              {
                id: 'call_parallel_1',
                type: 'function',
                function: {
                  name: 'get_weather',
                  arguments: '{"city":"Tokyo"}',
                },
              },
              {
                id: 'call_parallel_2',
                type: 'function',
                function: { name: 'get_time', arguments: '{"city":"Osaka"}' },
              },
            ],
          },
        ],
        tools: [
          {
            type: 'function',
            function: {
              name: 'get_weather',
              description: 'Look up weather for a city',
              parameters: {
                type: 'object',
                properties: {
                  city: { type: 'string', description: 'City name' },
                },
                required: ['city'],
              },
            },
          },
        ],
      }),
    },
    response: {
      bytes: 1536,
      truncated: false,
      type: 'json',
      headers: {
        'x-request-id': ['up-123'],
      },
      raw: JSON.stringify({
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              role: 'assistant',
              content: 'Tokyo is sunny and 22C.',
              tool_calls: [
                {
                  id: 'call_weather_1',
                  type: 'function',
                  function: {
                    name: 'get_weather',
                    arguments: '{"city":"Tokyo"}',
                  },
                },
              ],
            },
          },
        ],
        usage: {
          prompt_tokens: 120,
          completion_tokens: 45,
          total_tokens: 165,
        },
      }),
    },
    ...overrides,
  }
}

function makeDetail(payload: LogAuditPayload | string): LogAuditDetail {
  return {
    id: 1,
    log_id: 101,
    user_id: 1,
    created_at: 1735100000,
    request_id: 'req-audit-101',
    payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
  }
}

describe('AuditDialog', () => {
  let client: QueryClient
  const i18n = createInstance()

  beforeEach(async () => {
    await i18n.init({
      lng: 'en',
      resources: {
        en,
        zhCN: zh,
      },
      interpolation: { escapeValue: false },
    })
    client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    })
    client.clear()
  })

  function renderDialog(props: Partial<AuditDialogProps> = {}) {
    const log = props.log ?? makeLog()
    return render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <AuditDialog
            log={log}
            isAdmin
            open
            onOpenChange={vi.fn()}
            {...props}
          />
        </QueryClientProvider>
      </I18nextProvider>
    )
  }

  test('renders error state with retry instead of empty state when fetch fails', async () => {
    const spy = vi
      .spyOn(usageLogsApi, 'getLogAuditDetail')
      .mockResolvedValueOnce({
        success: false,
        message: 'Permission denied for audit log',
      })
      .mockResolvedValueOnce({
        success: true,
        data: makeDetail(makeRichAuditPayload()),
      })

    renderDialog()

    expect(
      await screen.findByText('Failed to load audit details')
    ).toBeVisible()
    expect(screen.getByText('Permission denied for audit log')).toBeVisible()
    expect(screen.queryByText('No audit details')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })
    expect(within(region).getByText('Tokyo is sunny and 22C.')).toBeVisible()
    expect(spy).toHaveBeenCalledTimes(2)
  })

  test('renders parse fallback when stored payload is malformed JSON', async () => {
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail('{broken-json'),
    })

    renderDialog()

    expect(
      await screen.findByText('Failed to parse audit payload')
    ).toBeVisible()
    expect(screen.getByText('Raw Audit Payload')).toBeVisible()
  })

  test('renders Reply-first ExchangeTab, keyboard-copyable IDs, mixed parallel tool messages, and persistent warning banner', async () => {
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(makeRichAuditPayload()),
    })

    renderDialog()

    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })
    const finalHeading = within(region).getByRole('heading', {
      level: 3,
      name: 'Final Reply',
    })
    const messagesHeading = within(region).getByRole('heading', {
      level: 3,
      name: /Messages \/ Input/,
    })
    // Direction B: Final Reply appears before Messages / Input in document order
    expect(
      finalHeading.compareDocumentPosition(messagesHeading) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()

    // Header context shows model, upstream mapping, and keyboard-focusable request ID button
    expect(screen.getByText('gpt-4o')).toBeVisible()
    expect(screen.getByText(/gpt-4o-2024-11-20/)).toBeVisible()
    expect(
      screen.getAllByRole('button', { name: 'Copy Request ID' })[0]
    ).toHaveTextContent('req-audit-101')

    // Mixed text + parallel multi-tool message (#3) preserves outer role badge and lists both tools
    expect(
      within(region).getByText('Let me check two cities in parallel.')
    ).toBeVisible()
    expect(within(region).getByText('#3.1')).toBeVisible()
    expect(within(region).getByText('#3.2')).toBeVisible()
    expect(screen.getByText('#3.1 Tool Call: get_weather')).toBeVisible()
    expect(screen.getByText('#3.2 Tool Call: get_time')).toBeVisible()
    expect(
      within(region).getAllByRole('button', { name: 'Copy message' }).length
    ).toBeGreaterThanOrEqual(2)

    // No nested <main> landmark inside the drawer
    expect(screen.queryByRole('main')).not.toBeInTheDocument()

    // Base64 in JSON message body is collapsed with explicit disclosure
    expect(
      screen.getByText(
        'Base64 collapsed for display · Copy includes full payload'
      )
    ).toBeVisible()

    // Raw Message Event is collapsed by default
    const rawToggle = screen.getAllByRole('button', {
      name: 'Raw Message Event',
    })[0]
    expect(rawToggle).toHaveAttribute('aria-expanded', 'false')

    // Persistent truncation warning alert stays visible across section switches
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Request body was truncated'
    )

    fireEvent.click(screen.getAllByRole('button', { name: /^Tools/ })[0])
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Request body was truncated'
    )
    expect(screen.getByRole('table')).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Name' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Copy Call ID' })).toBeVisible()
  })

  test('scroll-spy updates highlight without calling scrollTo or stealing focus', async () => {
    let observerCallback:
      | ((entries: IntersectionObserverEntry[]) => void)
      | undefined
    class MockIntersectionObserver {
      constructor(cb: (entries: IntersectionObserverEntry[]) => void) {
        observerCallback = cb
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)

    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(makeRichAuditPayload()),
    })

    renderDialog()
    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })
    const scrollToSpy = vi.fn()
    region.scrollTo = scrollToSpy

    const searchInput = screen.getByRole('searchbox', {
      name: 'Filter messages, tools, fields...',
    })
    searchInput.focus()
    expect(searchInput).toHaveFocus()

    const target = region.querySelector<HTMLElement>('#audit-exchange-final')
    expect(target).not.toBeNull()
    if (!target) throw new Error('Expected #audit-exchange-final target')

    act(() => {
      observerCallback?.([
        {
          isIntersecting: true,
          target,
          boundingClientRect: { top: 20 } as DOMRectReadOnly,
        } as unknown as IntersectionObserverEntry,
      ])
    })

    // Scroll-spy must NEVER trigger programmatic scrollTo or steal focus from search input
    expect(scrollToSpy).not.toHaveBeenCalled()
    expect(searchInput).toHaveFocus()

    // Desktop top-level nav keeps aria-current="page" even after scroll-spy sets highlightedTargetId
    const activeTopLinks = screen
      .getAllByRole('button', { name: /^Conversation & Reply/ })
      .filter((btn) => btn.getAttribute('aria-current') === 'page')
    expect(activeTopLinks.length).toBeGreaterThanOrEqual(1)

    // Mobile Jump button opens jump selector with human-readable label (mutually exclusive with Search)
    fireEvent.click(screen.getByRole('button', { name: 'Jump to item' }))
    const jumpTrigger = screen.getByRole('combobox', { name: 'Jump to item' })
    expect(jumpTrigger).toHaveTextContent('Final Reply')
    expect(jumpTrigger).not.toHaveTextContent('audit-exchange-final')
  })

  test('omits empty System Instructions on OpenAI Chat and empty Final Reply on pure tool-call response', async () => {
    const pureToolPayload = makeRichAuditPayload({
      response: {
        bytes: 512,
        truncated: false,
        type: 'json',
        raw: JSON.stringify({
          choices: [
            {
              finish_reason: 'tool_calls',
              message: {
                role: 'assistant',
                content: '',
                tool_calls: [
                  {
                    id: 'call_only_1',
                    type: 'function',
                    function: {
                      name: 'get_weather',
                      arguments: '{"city":"Tokyo"}',
                    },
                  },
                ],
              },
            },
          ],
        }),
      },
    })
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(pureToolPayload),
    })

    renderDialog()
    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })
    expect(
      within(region).queryByText('No system instructions parsed')
    ).not.toBeInTheDocument()
    expect(
      within(region).queryByRole('heading', { level: 3, name: 'Final Reply' })
    ).not.toBeInTheDocument()
    expect(
      within(region).getByText('1 tool events recorded in this response')
    ).toBeVisible()
    // Pure tool-call response auto-expands inline ToolEventCard in ExchangeTab (F11)
    expect(
      within(region).getByText('call_only_1', { exact: false })
    ).toBeVisible()
    // Truncated Copy cURL uses a single icon and explicit truncated copy (F7)
    const curlButton = screen.getByRole('button', {
      name: 'Copy cURL (Truncated)',
    })
    expect(curlButton).toBeVisible()
    expect(curlButton.querySelectorAll('svg')).toHaveLength(1)
  })

  test('preserves search across logs, highlights raw matches, and links to other matching sections', async () => {
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(makeRichAuditPayload()),
    })

    const log1 = makeLog({ id: 101, log_id: 101, request_id: 'req-1' })
    const log2 = makeLog({ id: 102, log_id: 102, request_id: 'req-2' })
    const { rerender } = renderDialog({ log: log1 })
    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })

    const searchInput = screen.getByRole('searchbox', {
      name: 'Filter messages, tools, fields...',
    })
    fireEvent.change(searchInput, { target: { value: 'Osaka' } })

    // Message #3 matches 'Osaka' and preserves #3 (not renumbered to #1)
    expect(within(region).getByText('#3')).toBeVisible()
    expect(within(region).queryByText('#1')).not.toBeInTheDocument()

    // Raw Payloads filters to matching blocks, renders keyboard-scrollable <pre>, and highlights matches
    fireEvent.click(screen.getAllByRole('button', { name: /^Raw Payloads/ })[0])
    const rawRegion = screen.getByRole('region', { name: 'Raw Payloads' })
    expect(
      within(rawRegion).getByRole('heading', { level: 3, name: 'Raw Request' })
    ).toBeVisible()
    expect(
      within(rawRegion).queryByRole('heading', {
        level: 3,
        name: 'Raw Response',
      })
    ).not.toBeInTheDocument()
    expect(rawRegion.querySelector('pre[tabindex="0"]')).not.toBeNull()
    expect(rawRegion.querySelector('mark')).toHaveTextContent('Osaka')

    // Searching a term that only matches Tools offers quick switch buttons in empty fallback
    fireEvent.change(searchInput, { target: { value: 'Look up weather' } })
    fireEvent.click(
      screen.getAllByRole('button', { name: /^Request & Metadata/ })[0]
    )
    expect(screen.getByText('Matches in other sections:')).toBeVisible()

    // Switching to another log preserves the active search query
    rerender(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <AuditDialog log={log2} isAdmin open onOpenChange={vi.fn()} />
        </QueryClientProvider>
      </I18nextProvider>
    )
    const nextSearchInput = await screen.findByRole('searchbox', {
      name: 'Filter messages, tools, fields...',
    })
    expect(nextSearchInput).toHaveValue('Look up weather')

    // Clearing search resets query
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear search' })[0])
    expect(nextSearchInput).toHaveValue('')
  })

  test('interpolates tool navigation labels in English and Chinese and decouples section selection from collapse toggle', async () => {
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(makeRichAuditPayload()),
    })

    renderDialog()
    await screen.findByRole('region', { name: 'Conversation & Reply' })

    fireEvent.click(screen.getAllByRole('button', { name: /^Tools/ })[0])
    expect(screen.getByText('Definition: get_weather')).toBeVisible()
    expect(screen.getByText('#1 Tool Call: get_weather')).toBeVisible()
    expect(screen.queryByText('Tool Call Nav Label')).not.toBeInTheDocument()

    const toggleBtn = screen.getByRole('button', {
      name: 'Toggle Tools items',
    })
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(toggleBtn)
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false')
    expect(
      screen.queryByText('Definition: get_weather')
    ).not.toBeInTheDocument()
    fireEvent.click(toggleBtn)
    expect(screen.getByText('Definition: get_weather')).toBeVisible()

    await act(() => i18n.changeLanguage('zhCN'))
    expect(screen.getByText('审计详情')).toBeVisible()
    expect(screen.getByText('定义：get_weather')).toBeVisible()
    expect(screen.getByText('#1 工具调用：get_weather')).toBeVisible()
  })

  test('supports macOS Alt+] via event.code and Prev/Next audit log buttons', async () => {
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(makeRichAuditPayload()),
    })

    const log1 = makeLog({ id: 101, log_id: 101, request_id: 'req-1' })
    const log2 = makeLog({ id: 102, log_id: 102, request_id: 'req-2' })
    const onSelectLog = vi.fn()

    renderDialog({
      log: log1,
      auditLogs: [log1, log2],
      onSelectLog,
    })

    await screen.findByRole('region', { name: 'Conversation & Reply' })

    // macOS Option+] emits key='‘' with code='BracketRight'
    fireEvent.keyDown(window, {
      altKey: true,
      key: '‘',
      code: 'BracketRight',
    })
    expect(onSelectLog).toHaveBeenCalledWith(log2)

    expect(
      screen.getByRole('button', { name: 'Previous audit log' })
    ).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Next audit log' }))
    expect(onSelectLog).toHaveBeenCalledTimes(2)
  })

  test('renders Upstream Error diagnostic card with direct jump to Raw Response (F1)', async () => {
    const errorPayload = makeRichAuditPayload({
      response: {
        bytes: 256,
        truncated: false,
        type: 'json',
        raw: JSON.stringify({
          error: {
            message: 'Rate limit reached for gpt-4o',
            type: 'rate_limit_error',
            code: '429',
          },
        }),
      },
    })
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(errorPayload),
    })

    renderDialog()
    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })
    expect(
      within(region).getByRole('heading', { level: 3, name: 'Upstream Error' })
    ).toBeVisible()
    expect(
      within(region).getByText('Rate limit reached for gpt-4o')
    ).toBeVisible()
    expect(within(region).getByText('rate_limit_error')).toBeVisible()
    expect(
      within(region).queryByRole('heading', { level: 3, name: 'Final Reply' })
    ).not.toBeInTheDocument()

    fireEvent.click(
      within(region).getByRole('button', { name: 'Inspect Raw Response' })
    )
    expect(
      await screen.findByRole('region', { name: 'Raw Payloads' })
    ).toBeVisible()
  })

  test('bridges non-error empty Final Reply to Raw Response when raw body exists (F1)', async () => {
    const emptyTextPayload = makeRichAuditPayload({
      response: {
        bytes: 64,
        truncated: false,
        type: 'json',
        raw: JSON.stringify({ id: 'resp_empty', choices: [] }),
      },
    })
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(emptyTextPayload),
    })

    renderDialog()
    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })
    expect(
      within(region).getByText(
        'No assistant reply text was extracted from the raw response.'
      )
    ).toBeVisible()
    expect(
      within(region).getByRole('button', { name: 'Inspect Raw Response' })
    ).toBeVisible()
  })

  test('keeps Copy cURL mounted during loading, preserves boundary focus, and hides off-page pager (F2, F10)', async () => {
    let resolveSecond: ((value: unknown) => void) | undefined
    const spy = vi
      .spyOn(usageLogsApi, 'getLogAuditDetail')
      .mockResolvedValueOnce({
        success: true,
        data: makeDetail(makeRichAuditPayload()),
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve as (value: unknown) => void
          }) as ReturnType<typeof usageLogsApi.getLogAuditDetail>
      )

    const log1 = makeLog({ id: 101, log_id: 101, request_id: 'req-1' })
    const log2 = makeLog({ id: 102, log_id: 102, request_id: 'req-2' })
    const offPageLog = makeLog({ id: 999, log_id: 999, request_id: 'req-999' })
    const onSelectLog = vi.fn()

    const { rerender } = renderDialog({
      log: log1,
      auditLogs: [log1, log2],
      onSelectLog,
    })

    await screen.findByRole('region', { name: 'Conversation & Reply' })
    const nextBtn = screen.getByRole('button', { name: 'Next audit log' })
    const prevBtn = screen.getByRole('button', { name: 'Previous audit log' })
    nextBtn.focus()
    expect(nextBtn).toHaveFocus()
    fireEvent.click(nextBtn)
    // Focus transfers away from boundary button before disabling
    expect(prevBtn).toHaveFocus()
    expect(onSelectLog).toHaveBeenCalledWith(log2)

    rerender(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <AuditDialog
            log={log2}
            isAdmin
            open
            onOpenChange={vi.fn()}
            auditLogs={[log1, log2]}
            onSelectLog={onSelectLog}
          />
        </QueryClientProvider>
      </I18nextProvider>
    )

    // While pending, Copy cURL remains mounted as a disabled placeholder
    expect(screen.getByRole('button', { name: 'Copy cURL' })).toBeDisabled()
    resolveSecond?.({ success: true, data: makeDetail(makeRichAuditPayload()) })
    await screen.findByRole('region', { name: 'Conversation & Reply' })

    // When current log is not in auditLogs (currentIndex === -1), dead pager is hidden
    rerender(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <AuditDialog
            log={offPageLog}
            isAdmin
            open
            onOpenChange={vi.fn()}
            auditLogs={[log1, log2]}
            onSelectLog={onSelectLog}
          />
        </QueryClientProvider>
      </I18nextProvider>
    )
    expect(
      screen.queryByRole('button', { name: 'Next audit log' })
    ).not.toBeInTheDocument()
    expect(spy).toHaveBeenCalled()
  })

  test('highlights structured tabs, auto-expands clamped messages on search, deduplicates expand button, and focuses search on / (F3, F4, F6, F7, F9, F10)', async () => {
    const longLine = Array.from(
      { length: 30 },
      (_, idx) => `Line ${idx + 1}: routine context payload entry`
    )
    longLine[28] = 'Line 29: needle-deep-match-token'
    const payload = makeRichAuditPayload({
      request: {
        bytes: 4096,
        truncated: false,
        raw: JSON.stringify({
          model: 'gpt-4o',
          temperature: 0.7,
          messages: [{ role: 'user', content: longLine.join('\n') }],
          tools: [
            {
              type: 'function',
              function: {
                name: 'get_weather',
                description: 'Look up weather needle-tool-match',
                parameters: {
                  type: 'object',
                  properties: {
                    city: { type: 'string', description: 'City name' },
                  },
                },
              },
            },
          ],
        }),
      },
      response: {
        bytes: 0,
        truncated: false,
        type: 'json',
        raw: '',
      },
    })
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(payload),
    })

    renderDialog()
    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })

    // Clamped long message renders only ONE Expand full height button (F9)
    expect(
      within(region).getAllByRole('button', { name: 'Expand full height' })
    ).toHaveLength(1)

    // Raw Payloads badge reflects only non-empty raw blocks (2, not 3 when response.raw is empty) (F7)
    const rawNavButtons = screen.getAllByRole('button', {
      name: /^Raw Payloads/,
    })
    expect(rawNavButtons[0]).toHaveTextContent('2')

    // Request & Metadata includes copyable Request ID and Time for mobile access (F4)
    fireEvent.click(
      screen.getAllByRole('button', { name: /^Request & Metadata/ })[0]
    )
    const requestRegion = screen.getByRole('region', {
      name: 'Request & Metadata',
    })
    expect(
      within(requestRegion).getByRole('button', { name: 'Copy Request ID' })
    ).toHaveTextContent('req-audit-101')
    expect(within(requestRegion).getByText('Time')).toBeVisible()

    // Switch back to Conversation & Reply and press '/' to focus search (F10)
    fireEvent.click(
      screen.getAllByRole('button', { name: /^Conversation & Reply/ })[0]
    )
    fireEvent.keyDown(window, { key: '/' })
    const searchInput = screen.getAllByRole('searchbox', {
      name: 'Filter messages, tools, fields...',
    })[0]
    fireEvent.change(searchInput, {
      target: { value: 'needle-deep-match-token' },
    })

    // Matching long message auto-expands (no Expand button) and highlights <mark> (F3)
    const exchangeRegion = screen.getByRole('region', {
      name: 'Conversation & Reply',
    })
    expect(
      within(exchangeRegion).queryByRole('button', {
        name: 'Expand full height',
      })
    ).not.toBeInTheDocument()
    expect(exchangeRegion.querySelector('mark')).toHaveTextContent(
      'needle-deep-match-token'
    )

    // Tools tab highlights matches too (F3)
    fireEvent.change(searchInput, {
      target: { value: 'needle-tool-match' },
    })
    fireEvent.click(screen.getAllByRole('button', { name: /^Tools/ })[0])
    const toolsRegion = screen.getByRole('region', { name: 'Tools' })
    expect(toolsRegion.querySelector('mark')).toHaveTextContent(
      'needle-tool-match'
    )

    // Labeled <pre tabIndex={0}> in Raw Payloads (F6)
    fireEvent.change(searchInput, { target: { value: '' } })
    fireEvent.click(screen.getAllByRole('button', { name: /^Raw Payloads/ })[0])
    const rawRegion = screen.getByRole('region', { name: 'Raw Payloads' })
    const preEl = rawRegion.querySelector('pre[tabindex="0"]')
    expect(preEl).not.toBeNull()
    expect(preEl).toHaveAttribute('aria-label', 'Raw Request')
  })

  test('intercepts Escape in search input without closing drawer and toggles mobile Search/Jump exclusively (F3, F4)', async () => {
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(makeRichAuditPayload()),
    })
    const onOpenChange = vi.fn()
    renderDialog({ onOpenChange })
    await screen.findByRole('region', { name: 'Conversation & Reply' })

    const searchBtn = screen.getByRole('button', {
      name: 'Filter audit content',
    })
    const jumpBtn = screen.getByRole('button', { name: 'Jump to item' })
    fireEvent.click(searchBtn)
    expect(searchBtn).toHaveAttribute('aria-expanded', 'true')
    expect(jumpBtn).toHaveAttribute('aria-expanded', 'false')

    const searchInput = screen.getByRole('searchbox', {
      name: 'Filter messages, tools, fields...',
    })
    fireEvent.change(searchInput, { target: { value: 'Osaka' } })

    // Even with an active search query, Search button can collapse cleanly without locking up
    fireEvent.click(searchBtn)
    expect(searchBtn).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(jumpBtn)
    expect(jumpBtn).toHaveAttribute('aria-expanded', 'true')

    // Pressing Escape inside search input clears query without closing dialog
    fireEvent.click(searchBtn)
    searchInput.focus()
    fireEvent.keyDown(searchInput, { key: 'Escape' })
    expect(searchInput).toHaveValue('')
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  test('clamps long Reasoning with Copy button, auto-expands Raw Message Event on raw-only match, and renders error param (F5, F6, F9)', async () => {
    const longReasoning = Array.from(
      { length: 14 },
      (_, idx) => `Thought step ${idx + 1}: analyzing parameter constraints.`
    ).join('\n')
    const payload = makeRichAuditPayload({
      request: {
        bytes: 1024,
        truncated: false,
        raw: JSON.stringify({
          model: 'gpt-4o',
          messages: [
            {
              role: 'user',
              content: 'Hello',
              cache_control: { type: 'ephemeral_raw_marker' },
            },
          ],
        }),
      },
      response: {
        bytes: 1024,
        truncated: false,
        type: 'json',
        raw: JSON.stringify({
          error: {
            message: 'Invalid parameter value',
            type: 'invalid_request_error',
            param: 'messages[0].content',
          },
          choices: [
            {
              message: {
                role: 'assistant',
                reasoning_content: longReasoning,
                content: 'Done.',
              },
            },
          ],
        }),
      },
    })
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(payload),
    })

    renderDialog()
    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })

    // Upstream Error surfaces copyable param (F9)
    expect(
      within(region).getByRole('button', { name: 'Copy error parameter' })
    ).toHaveTextContent('Param: messages[0].content')

    // Long Reasoning is clamped by default and provides Expand full height (F5)
    const reasoningSection = region.querySelector<HTMLElement>(
      '#audit-exchange-reasoning'
    )
    expect(reasoningSection).not.toBeNull()
    if (!reasoningSection) throw new Error('Expected reasoning section')
    expect(
      within(reasoningSection).getByRole('button', {
        name: 'Expand full height',
      })
    ).toBeVisible()
    expect(
      within(reasoningSection).getByRole('button', { name: 'Copy' })
    ).toBeVisible()

    // Searching a raw-only field auto-expands Raw Message Event with visible highlight (F6)
    const searchInput = screen.getByRole('searchbox', {
      name: 'Filter messages, tools, fields...',
    })
    fireEvent.change(searchInput, {
      target: { value: 'ephemeral_raw_marker' },
    })
    const rawToggle = within(region).getByRole('button', {
      name: /Raw Message Event/,
    })
    expect(rawToggle).toHaveAttribute('aria-expanded', 'true')
    expect(region.querySelector('mark')).toHaveTextContent(
      'ephemeral_raw_marker'
    )
  })

  test('preserves section and search when reopening same log, shows Channel/Cost, and places SSE summary in Request & Metadata (F10, F11, F16)', async () => {
    const ssePayload = makeRichAuditPayload({
      source: {
        protocol: 'openai_chat',
        endpoint: '/v1/chat/completions',
        original_model: 'gpt-4o',
        upstream_model: 'gpt-4o-mini',
        stream: true,
      },
      response: {
        bytes: 512,
        truncated: false,
        type: 'stream',
        raw: 'data: {"choices":[{"delta":{"content":"Hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      },
    })
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(ssePayload),
    })

    const log = makeLog({
      id: 101,
      log_id: 101,
      channel: 7,
      channel_name: 'Primary-OpenAI',
      quota: 5000,
    })
    const { rerender } = renderDialog({ log })
    await screen.findByRole('region', { name: 'Conversation & Reply' })

    // Channel & Cost visible in header for admin (F10)
    expect(screen.getByText(/#7 Primary-OpenAI/)).toBeVisible()

    // Switch to Request & Metadata and verify SSE Event Summary & copyable routing fields (F11, F16)
    fireEvent.click(
      screen.getAllByRole('button', { name: /^Request & Metadata/ })[0]
    )
    const requestRegion = screen.getByRole('region', {
      name: 'Request & Metadata',
    })
    expect(
      within(requestRegion).getByRole('heading', {
        level: 3,
        name: 'SSE Event Summary',
      })
    ).toBeVisible()
    expect(
      within(requestRegion).getByRole('button', { name: 'Copy Endpoint' })
    ).toBeVisible()

    const searchInput = screen.getByRole('searchbox', {
      name: 'Filter messages, tools, fields...',
    })
    fireEvent.change(searchInput, { target: { value: 'gpt-4o' } })

    // Close and reopen same log (e.g., jumping to Log Details and back) preserves state (F10)
    rerender(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <AuditDialog log={log} isAdmin open={false} onOpenChange={vi.fn()} />
        </QueryClientProvider>
      </I18nextProvider>
    )
    rerender(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <AuditDialog log={log} isAdmin open onOpenChange={vi.fn()} />
        </QueryClientProvider>
      </I18nextProvider>
    )
    expect(
      await screen.findByRole('region', { name: 'Request & Metadata' })
    ).toBeVisible()
    expect(
      screen.getByRole('searchbox', {
        name: 'Filter messages, tools, fields...',
      })
    ).toHaveValue('gpt-4o')
  })

  test('renders ErrorState with role="alert" when switching to a failing log (F8)', async () => {
    vi.spyOn(usageLogsApi, 'getLogAuditDetail')
      .mockResolvedValueOnce({
        success: true,
        data: makeDetail(makeRichAuditPayload()),
      })
      .mockResolvedValueOnce({
        success: false,
        message: 'Upstream audit record missing',
      })

    const log1 = makeLog({ id: 101, log_id: 101 })
    const log2 = makeLog({ id: 102, log_id: 102 })
    const { rerender } = renderDialog({
      log: log1,
      auditLogs: [log1, log2],
      onSelectLog: vi.fn(),
    })
    await screen.findByRole('region', { name: 'Conversation & Reply' })

    rerender(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <AuditDialog
            log={log2}
            isAdmin
            open
            onOpenChange={vi.fn()}
            auditLogs={[log1, log2]}
            onSelectLog={vi.fn()}
          />
        </QueryClientProvider>
      </I18nextProvider>
    )

    const errorAlert = await screen.findByRole('alert')
    expect(errorAlert).toHaveTextContent('Failed to load audit details')
    expect(errorAlert).toHaveTextContent('Upstream audit record missing')
  })

  test('does not nest Retry button inside preview button when inline image fails (F1)', async () => {
    const imgPayload = makeRichAuditPayload({
      response: {
        bytes: 256,
        truncated: false,
        type: 'json',
        raw: JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: '![Broken](https://example.com/expired.png)',
              },
            },
          ],
        }),
      },
    })
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(imgPayload),
    })

    renderDialog()
    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })
    const img = within(region).getByRole('img', { name: 'Broken' })
    fireEvent.error(img)

    const retryBtn = within(region).getByRole('button', { name: 'Retry' })
    expect(retryBtn).toBeVisible()
    // Ensure Retry <button> is NOT nested inside an ancestor <button>
    expect(retryBtn.parentElement?.closest('button')).toBeNull()
  })

  test('auto-expands clamped message on nested tool jump, allows collapsing search-expanded cards, surfaces Upstream Request ID, and steps matches (F2, F7, F9, F11)', async () => {
    const longIntro = Array.from(
      { length: 28 },
      (_, idx) => `Context line ${idx + 1}: repeated alpha-token detail`
    ).join('\n')
    const payload = makeRichAuditPayload({
      request: {
        bytes: 4096,
        truncated: false,
        raw: JSON.stringify({
          model: 'gpt-4o',
          messages: [
            {
              role: 'assistant',
              content: longIntro,
              tool_calls: [
                {
                  id: 'call_nested_1',
                  type: 'function',
                  function: {
                    name: 'get_weather',
                    arguments: '{"city":"Kyoto"}',
                  },
                },
              ],
            },
          ],
        }),
      },
    })
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(payload),
    })

    renderDialog({
      log: makeLog({ upstream_request_id: 'up-req-98765' }),
    })
    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })

    // Upstream Request ID is visible and copyable in Header (F9)
    expect(
      screen.getByRole('button', { name: 'Copy Upstream Request ID' })
    ).toHaveTextContent('up-req-98765')

    // Card is initially clamped; clicking nested tool outline item auto-expands it (F2)
    expect(
      within(region).getByRole('button', { name: 'Expand full height' })
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole('button', { name: /#1\.1 Tool Call: get_weather/ })
    )
    expect(
      within(region).getByRole('button', { name: 'Collapse view' })
    ).toBeVisible()

    // Search-expanded card still allows manual Collapse view (F7)
    const searchInput = screen.getByRole('searchbox', {
      name: 'Filter messages, tools, fields...',
    })
    fireEvent.change(searchInput, { target: { value: 'alpha-token' } })
    const collapseBtn = within(region).getByRole('button', {
      name: 'Collapse view',
    })
    fireEvent.click(collapseBtn)
    expect(
      within(region).getByRole('button', { name: 'Expand full height' })
    ).toBeVisible()

    // Raw Payloads provides Previous/Next match stepping controls (F11)
    fireEvent.click(screen.getAllByRole('button', { name: /^Raw Payloads/ })[0])
    const rawRegion = screen.getByRole('region', { name: 'Raw Payloads' })
    expect(
      within(rawRegion).getAllByRole('button', { name: 'Next match' })[0]
    ).toBeVisible()
    fireEvent.click(
      within(rawRegion).getAllByRole('button', { name: 'Next match' })[0]
    )
    expect(within(rawRegion).getAllByText(/Match 2 of/)[0]).toBeVisible()
  })

  test('binds aria-labelledby on jump targets, resets inline tools & markdown view on jump/search, and preserves amber alert icon class (F1, F4, F13)', async () => {
    const payload = makeRichAuditPayload({
      response: {
        bytes: 1024,
        truncated: false,
        type: 'json',
        raw: JSON.stringify({
          choices: [
            {
              finish_reason: 'tool_calls',
              message: {
                role: 'assistant',
                content: '**Bold summary** with alpha-hit and beta-hit',
                tool_calls: [
                  {
                    id: 'call_resp_1',
                    type: 'function',
                    function: {
                      name: 'lookup_weather',
                      arguments: '{"city":"Osaka"}',
                    },
                  },
                ],
              },
            },
          ],
        }),
      },
    })
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(payload),
    })

    renderDialog()
    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })

    // F1: Focusable jump target sections & conversation cards expose accessible labels via aria-labelledby
    const focusableTargets = [
      ...region.querySelectorAll<HTMLElement>(
        'section[id][tabindex="-1"], article[id][tabindex="-1"]'
      ),
    ]
    expect(focusableTargets.length).toBeGreaterThan(0)
    for (const target of focusableTargets) {
      const labelledBy = target.getAttribute('aria-labelledby')
      const ariaLabel = target.getAttribute('aria-label')
      expect(Boolean(labelledBy || ariaLabel)).toBe(true)
      if (labelledBy) {
        const headingEl = region.querySelector(`[id="${labelledBy}"]`)
        expect(headingEl?.textContent?.trim().length).toBeGreaterThan(0)
      }
    }

    // F4: Clicking Tool Calls outline item expands inline tool calls even after manual collapse
    const inlineToolToggle = within(region).getByRole('button', {
      name: /1 tool events recorded in this response/,
    })
    expect(inlineToolToggle).toHaveAttribute('aria-expanded', 'false')
    const toolCallsOutlineBtn = screen.getByRole('button', {
      name: /^Tool Calls.*1 tool events/,
    })
    fireEvent.click(toolCallsOutlineBtn)
    expect(inlineToolToggle).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(inlineToolToggle)
    expect(inlineToolToggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toolCallsOutlineBtn)
    expect(inlineToolToggle).toHaveAttribute('aria-expanded', 'true')

    // F4: Switching Markdown to Rendered view during search resets when search query changes
    const searchInput = screen.getByRole('searchbox', {
      name: 'Filter messages, tools, fields...',
    })
    fireEvent.change(searchInput, { target: { value: 'alpha-hit' } })
    fireEvent.click(
      within(region).getByRole('button', { name: 'Rendered view' })
    )
    expect(
      within(region).getByRole('button', { name: 'Highlight matches' })
    ).toBeVisible()
    fireEvent.change(searchInput, { target: { value: 'beta-hit' } })
    expect(
      within(region).getByRole('button', { name: 'Rendered view' })
    ).toBeVisible()

    // F13: Warning banner Alert overrides *:[svg]:text-current with amber icon color
    const alert = screen.getByRole('alert')
    expect(alert.className).toContain('*:[svg]:text-amber-700')
  })

  test('assigns distinct multi-image alt text and ignores modified arrow keys in image lightbox (F15)', async () => {
    const imgPayload = makeRichAuditPayload({
      response: {
        bytes: 512,
        truncated: false,
        type: 'json',
        raw: JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content:
                  '![](https://example.com/a.png)\n![](https://example.com/b.png)',
              },
            },
          ],
        }),
      },
    })
    vi.spyOn(usageLogsApi, 'getLogAuditDetail').mockResolvedValue({
      success: true,
      data: makeDetail(imgPayload),
    })

    renderDialog()
    const region = await screen.findByRole('region', {
      name: 'Conversation & Reply',
    })

    const finalSection = region.querySelector<HTMLElement>(
      '#audit-exchange-final'
    )
    if (!finalSection) {
      throw new Error('Expected #audit-exchange-final section')
    }
    expect(
      within(finalSection).getByRole('img', { name: 'Image #1' })
    ).toBeVisible()
    expect(
      within(finalSection).getByRole('img', { name: 'Image #2' })
    ).toBeVisible()

    fireEvent.click(
      within(finalSection).getByRole('button', { name: 'Preview image 1' })
    )
    expect(await screen.findByText('1 / 2')).toBeVisible()

    // Modified arrow keys must NOT hijack browser navigation shortcuts
    fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true })
    expect(screen.getByText('1 / 2')).toBeVisible()
    fireEvent.keyDown(window, { key: 'ArrowRight', metaKey: true })
    expect(screen.getByText('1 / 2')).toBeVisible()

    // Plain ArrowRight advances to Image #2
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(screen.getByText('2 / 2')).toBeVisible()
  })
})

describe('audit-dialog-utils', () => {
  test('buildGatewayCurl marks truncated flag without zsh-breaking comment and keeps only safe headers', () => {
    const payload = makeRichAuditPayload()
    const view = buildAuditViewModel(payload, JSON.stringify(payload))
    const result = buildGatewayCurl(view)

    expect(result.truncated).toBe(true)
    expect(result.command.startsWith('curl -X POST')).toBe(true)
    expect(result.command).not.toContain('# WARNING:')
    expect(result.command).toContain('openai-beta: assistants=v2')
    expect(result.command).not.toContain('sk-secret-should-strip')
    expect(result.command).toContain('Authorization: Bearer <YOUR_API_KEY>')
  })

  test('compactLargePayloadForDisplay reports compacted count and formats byte sizes', () => {
    const input = `{"b64_json":"${'A'.repeat(400)}"}`
    const compacted = compactLargePayloadForDisplay(input, 'en')
    expect(compacted.compactedCount).toBe(1)
    expect(compacted.text).toContain('<base64 image,')
  })

  test('formatPreviewImageSource formats data URI with mime type and byte unit', () => {
    const label = formatPreviewImageSource(
      {
        id: 'data-1',
        source: 'data',
        url: `data:image/png;base64,${'A'.repeat(2048)}`,
      },
      'en'
    )
    expect(label).toMatch(/^image\/png · \d+(\.\d+)? KB$/)
  })

  test('createObjectUrlFromDataImage accepts URL-safe Base64 without padding', () => {
    const createSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:mock-url')
    const url = createObjectUrlFromDataImage('data:image/png;base64,SGVsbG8-_w')
    expect(url).toBe('blob:mock-url')
    expect(createSpy).toHaveBeenCalledTimes(1)
    createSpy.mockRestore()
  })

  test('detectImagePreviews ignores opaque base64 signatures and encrypted_content while keeping real images', () => {
    const opaqueToken = 'X'.repeat(300)
    const pngMagic = `iVBORw0KGgo${'A'.repeat(24)}`
    expect(
      detectImagePreviews({
        thinking: { signature: opaqueToken },
        encrypted_content: opaqueToken,
      })
    ).toEqual([])

    const explicit = detectImagePreviews({
      source: { type: 'base64', media_type: 'image/webp', data: opaqueToken },
    })
    expect(explicit).toHaveLength(1)
    expect(explicit[0]?.url).toBe(`data:image/webp;base64,${opaqueToken}`)

    const magic = detectImagePreviews({ payload: pngMagic })
    expect(magic).toHaveLength(1)
    expect(magic[0]?.url).toBe(`data:image/png;base64,${pngMagic}`)
  })

  test('compactLargePayloadForDisplay compacts Claude source.data and Gemini inlineData.data without touching plain data fields (F5)', () => {
    const b64 = 'A'.repeat(400)
    const claude = `{"type":"image","source":{"type":"base64","media_type":"image/png","data":"${b64}"}}`
    const gemini = `{"inlineData":{"mimeType":"image/jpeg","data":"${b64}"}}`
    const plain = `{"data":"${b64}","note":"not media"}`

    const claudeRes = compactLargePayloadForDisplay(claude, 'en')
    expect(claudeRes.compactedCount).toBe(1)
    expect(claudeRes.text).toContain('<base64 image,')

    const geminiRes = compactLargePayloadForDisplay(gemini, 'en')
    expect(geminiRes.compactedCount).toBe(1)
    expect(geminiRes.text).toContain('<base64 image,')

    const plainRes = compactLargePayloadForDisplay(plain, 'en')
    expect(plainRes.compactedCount).toBe(0)
    expect(plainRes.text).toBe(plain)
  })

  test('extractLineContextWindow returns surrounding numbered lines and centers long lines on targetOffset (F5)', () => {
    const text = ['l1', 'l2', 'l3', 'l4 match-here', 'l5', 'l6'].join('\n')
    const win = extractLineContextWindow(text, 4, text.indexOf('match-here'), 1)
    expect(win.totalLines).toBe(6)
    expect(win.lines.map((line) => line.lineNumber)).toEqual([3, 4, 5])
    expect(win.lines.find((line) => line.isTarget)?.text).toBe('l4 match-here')

    const singleLong = `${'x'.repeat(300)}NEEDLE${'y'.repeat(300)}`
    const singleWin = extractLineContextWindow(
      singleLong,
      1,
      singleLong.indexOf('NEEDLE'),
      1,
      80
    )
    expect(singleWin.lines[0]?.text).toContain('NEEDLE')
    expect(singleWin.lines[0]?.text.startsWith('…')).toBe(true)
    expect(singleWin.lines[0]?.text.endsWith('…')).toBe(true)
  })

  test('findTextMatchSnippets returns accurate line numbers and context for large payloads (F11)', () => {
    const text =
      'line one\nsecond line target-hit here\nthird\nfourth target-hit end'
    const snippets = findTextMatchSnippets(text, 'target-hit', 10)
    expect(snippets).toHaveLength(2)
    expect(snippets[0]?.lineNumber).toBe(2)
    expect(snippets[0]?.snippet).toContain('target-hit')
    expect(snippets[1]?.lineNumber).toBe(4)
  })
})
