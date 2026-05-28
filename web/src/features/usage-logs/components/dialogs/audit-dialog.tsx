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
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FileSearch,
  FileText,
  Terminal,
} from 'lucide-react'
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'

import {
  sideDrawerContentClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { StatusBadge, type StatusVariant } from '@/components/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { toIntlLocale } from '@/i18n/languages'
import {
  formatLogQuota,
  formatTimestampToDate,
  formatUseTime,
} from '@/lib/format'
import {
  createServerError,
  getServerErrorMessage,
} from '@/lib/server-error-message'

import { getLogAuditDetail } from '../../api'
import type { UsageLog } from '../../data/schema'
import {
  buildAuditViewModel,
  parseLogAuditPayload,
  type AuditViewModel,
} from '../../lib/audit'
import {
  buildGatewayCurl,
  formatByteCountDisplay,
} from '../../lib/audit-dialog-utils'
import { formatModelName, parseLogOther } from '../../lib/format'
import { getLogTypeConfig, isTimingLogType } from '../../lib/utils'
import { useOptionalUsageLogsContext } from '../usage-logs-provider'
import { buildAuditNavItems } from './audit/audit-helpers'
import { AuditImagePreviewDialog } from './audit/audit-media'
import { AuditSectionNav } from './audit/audit-nav'
import {
  AuditCopyButton,
  AuditLoadingSkeleton,
  AuditWarningsBanner,
  InlineCopyChip,
  RawEventDebugBlock,
} from './audit/audit-primitives'
import {
  ExchangeTab,
  RawTab,
  RequestMetadataTab,
  ToolsTab,
} from './audit/audit-tabs'
import {
  AUDIT_SECTIONS,
  AuditAnnouncerContext,
  EMPTY_AUDIT_LOGS,
  EMPTY_NAV_CHILDREN,
  RAW_TARGET_IDS,
  type AuditImagePreviewState,
  type AuditSectionKey,
  type JumpRequest,
  type MobileToolMode,
  type OtherSectionMatch,
  type PreviewOpenHandler,
} from './audit/types'

export interface AuditDialogProps {
  log: UsageLog
  isAdmin: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  auditLogs?: UsageLog[]
  onSelectLog?: (log: UsageLog) => void
  onOpenDetails?: (log: UsageLog) => void
}

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Mac|iPhone|iPad|iPod/i.test(
    navigator.platform || navigator.userAgent || ''
  )
}

function AuditDrawerBody(props: {
  view: AuditViewModel
  requestId?: string
  upstreamRequestId?: string
  createdAt?: number
  channelLabel?: string
  costLabel?: string
  activeSection: AuditSectionKey
  searchQuery: string
  previewOpen: boolean
  onSearchChange: (value: string) => void
  onSelectSection: (section: AuditSectionKey) => void
  onPreviewOpenChange?: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const announce = useContext(AuditAnnouncerContext)
  const [highlightedTargetId, setHighlightedTargetId] = useState<
    string | undefined
  >()
  const [jumpRequest, setJumpRequest] = useState<JumpRequest | null>(null)
  const [previewState, setPreviewState] = useState<AuditImagePreviewState>(null)
  // Keep mobile search visible across log switches when an active query exists (F4)
  const [mobileToolMode, setMobileToolMode] = useState<MobileToolMode>(() =>
    props.searchQuery.trim() ? 'search' : 'closed'
  )
  const regionRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const suppressSpyUntilRef = useRef(0)
  const jumpNonceRef = useRef(0)

  const navItems = useMemo(
    () =>
      buildAuditNavItems(
        props.view,
        props.searchQuery,
        t,
        props.requestId,
        props.createdAt,
        props.channelLabel,
        props.costLabel,
        props.upstreamRequestId
      ),
    [
      props.channelLabel,
      props.costLabel,
      props.createdAt,
      props.requestId,
      props.searchQuery,
      props.upstreamRequestId,
      props.view,
      t,
    ]
  )

  const otherMatches = useMemo<OtherSectionMatch[]>(
    () =>
      navItems
        .filter(
          (item) =>
            item.key !== props.activeSection &&
            typeof item.matchCount === 'number' &&
            item.matchCount > 0
        )
        .map((item) => ({
          key: item.key,
          label: item.label,
          count: item.matchCount ?? 0,
        })),
    [navItems, props.activeSection]
  )

  const activeSectionMeta = AUDIT_SECTIONS.find(
    (item) => item.key === props.activeSection
  )
  const activeNav = navItems.find((item) => item.key === props.activeSection)

  // Announce debounced search result counts to screen readers (F6)
  useEffect(() => {
    const trimmed = props.searchQuery.trim()
    if (!trimmed) return
    const timer = window.setTimeout(() => {
      const count = activeNav?.matchCount ?? 0
      announce(
        t('{{count}} matching items in {{section}}', {
          count,
          section: t(activeSectionMeta?.label ?? 'Audit Details'),
        })
      )
    }, 350)
    return () => window.clearTimeout(timer)
  }, [
    activeNav?.matchCount,
    activeSectionMeta?.label,
    announce,
    props.searchQuery,
    t,
  ])

  // Press '/' outside inputs to focus search; only toggle mobile mode on < lg (F14)
  useEffect(() => {
    if (props.previewOpen) return
    function handleSlashShortcut(event: KeyboardEvent) {
      if (event.key !== '/' || event.altKey || event.ctrlKey || event.metaKey) {
        return
      }
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      event.preventDefault()
      const isDesktop =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(min-width: 1024px)').matches
      if (!isDesktop) {
        setMobileToolMode('search')
      }
      window.setTimeout(() => {
        searchInputRef.current?.focus()
      }, 0)
    }
    window.addEventListener('keydown', handleSlashShortcut)
    return () => window.removeEventListener('keydown', handleSlashShortcut)
  }, [props.previewOpen])

  // Capture-phase Escape guard so pressing Escape inside the search box never bubbles to close Base UI Sheet (F4, F14)
  useEffect(() => {
    function handleCaptureEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      const input = searchInputRef.current
      if (!input || document.activeElement !== input) return
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      if (props.searchQuery) {
        props.onSearchChange('')
      } else {
        input.blur()
        setMobileToolMode((current) =>
          current === 'search' ? 'closed' : current
        )
      }
    }
    window.addEventListener('keydown', handleCaptureEscape, true)
    return () =>
      window.removeEventListener('keydown', handleCaptureEscape, true)
  }, [props])

  const handleSelectSection = useCallback(
    (section: AuditSectionKey) => {
      props.onSelectSection(section)
      setHighlightedTargetId(undefined)
      setJumpRequest(null)
      if (regionRef.current) {
        regionRef.current.scrollTop = 0
      }
    },
    [props]
  )

  const handleJumpToItem = useCallback(
    (section: AuditSectionKey, targetId: string) => {
      if (section !== props.activeSection) {
        props.onSelectSection(section)
      }
      jumpNonceRef.current += 1
      setHighlightedTargetId(targetId)
      setJumpRequest({ targetId, nonce: jumpNonceRef.current })
    },
    [props]
  )

  // Programmatic scroll & focus ONLY fires on explicit jumpRequest; double-tick lets auto-expanded cards settle (F2)
  useEffect(() => {
    if (!jumpRequest) return
    suppressSpyUntilRef.current = Date.now() + 450
    let innerTimer: number | null = null
    const outerTimer = window.setTimeout(() => {
      innerTimer = window.setTimeout(() => {
        const container = regionRef.current
        if (!container) return
        const target = findElementById(container, jumpRequest.targetId)
        if (!target) return

        const prefersReducedMotion =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const containerRect = container.getBoundingClientRect()
        const targetRect = target.getBoundingClientRect()
        const top = Math.max(
          0,
          container.scrollTop + targetRect.top - containerRect.top - 16
        )
        if (typeof container.scrollTo === 'function') {
          container.scrollTo({
            top,
            behavior: prefersReducedMotion ? 'auto' : 'smooth',
          })
        } else {
          container.scrollTop = top
        }
        target.focus({ preventScroll: true })
      }, 0)
    }, 0)
    return () => {
      window.clearTimeout(outerTimer)
      if (innerTimer !== null) window.clearTimeout(innerTimer)
    }
  }, [jumpRequest, props.activeSection])

  // Read-only scroll-spy ONLY updates highlightedTargetId; never scrolls or steals focus
  useEffect(() => {
    const container = regionRef.current
    if (!container || typeof IntersectionObserver === 'undefined') return

    const targetIds = (activeNav?.children ?? EMPTY_NAV_CHILDREN).map(
      (child) => child.targetId
    )
    if (targetIds.length === 0) return

    const elements = targetIds
      .map((id) => findElementById(container, id))
      .filter((el): el is HTMLElement => el !== null)
    if (elements.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (Date.now() < suppressSpyUntilRef.current) return
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        const topId = visible[0]?.target?.id
        if (topId) {
          setHighlightedTargetId(topId)
        }
      },
      {
        root: container,
        rootMargin: '-10% 0px -72% 0px',
        threshold: 0,
      }
    )

    for (const el of elements) {
      observer.observe(el)
    }
    return () => observer.disconnect()
  }, [activeNav?.children, props.activeSection])

  const { onPreviewOpenChange } = props
  useEffect(() => {
    onPreviewOpenChange?.(Boolean(previewState))
  }, [onPreviewOpenChange, previewState])

  const openPreview = useCallback<PreviewOpenHandler>(
    (item, imageIndex = 0) => {
      setPreviewState({ item, imageIndex })
    },
    []
  )

  const { onSearchChange } = props
  const clearSearch = useCallback(() => onSearchChange(''), [onSearchChange])

  return (
    <div className='grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden lg:grid-cols-[16rem_minmax(0,1fr)] lg:grid-rows-1'>
      <AuditSectionNav
        activeSection={props.activeSection}
        highlightedTargetId={highlightedTargetId}
        items={navItems}
        searchQuery={props.searchQuery}
        searchInputRef={searchInputRef}
        mobileToolMode={mobileToolMode}
        onMobileToolModeChange={setMobileToolMode}
        onSearchChange={props.onSearchChange}
        onSelectSection={handleSelectSection}
        onJumpToItem={handleJumpToItem}
      />
      <div
        ref={regionRef}
        role='region'
        aria-label={t(activeSectionMeta?.label ?? 'Audit Details')}
        className={sideDrawerFormClassName(
          'min-w-0 gap-4 px-4 py-4 sm:px-6 sm:py-5'
        )}
      >
        {props.activeSection === 'exchange' && (
          <ExchangeTab
            view={props.view}
            upstreamRequestId={props.upstreamRequestId}
            activeJumpTargetId={jumpRequest?.targetId}
            activeJumpNonce={jumpRequest?.nonce}
            searchQuery={props.searchQuery}
            otherMatches={otherMatches}
            onSelectSection={handleSelectSection}
            onClearSearch={clearSearch}
            onOpenTools={() => handleSelectSection('tools')}
            onJumpToTarget={(targetId) =>
              handleJumpToItem('exchange', targetId)
            }
            onJumpToRawResponse={() =>
              handleJumpToItem('raw', RAW_TARGET_IDS.response)
            }
            onPreviewOpen={openPreview}
          />
        )}
        {props.activeSection === 'request' && (
          <RequestMetadataTab
            view={props.view}
            requestId={props.requestId}
            upstreamRequestId={props.upstreamRequestId}
            createdAt={props.createdAt}
            channelLabel={props.channelLabel}
            costLabel={props.costLabel}
            searchQuery={props.searchQuery}
            otherMatches={otherMatches}
            onSelectSection={handleSelectSection}
            onClearSearch={clearSearch}
          />
        )}
        {props.activeSection === 'tools' && (
          <ToolsTab
            view={props.view}
            searchQuery={props.searchQuery}
            otherMatches={otherMatches}
            onSelectSection={handleSelectSection}
            onClearSearch={clearSearch}
            onPreviewOpen={openPreview}
          />
        )}
        {props.activeSection === 'raw' && (
          <RawTab
            view={props.view}
            searchQuery={props.searchQuery}
            otherMatches={otherMatches}
            onSelectSection={handleSelectSection}
            onClearSearch={clearSearch}
            onPreviewOpen={openPreview}
          />
        )}
      </div>
      {previewState && (
        <AuditImagePreviewDialog
          state={previewState}
          onOpenChange={(open) => {
            if (!open) setPreviewState(null)
          }}
          onImageIndexChange={(imageIndex) => {
            setPreviewState((current) =>
              current ? { ...current, imageIndex } : null
            )
          }}
        />
      )}
    </div>
  )
}

export function AuditDialog(props: AuditDialogProps) {
  const { t, i18n } = useTranslation()
  const intlLocale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const logsContext = useOptionalUsageLogsContext()
  const sensitiveVisible = logsContext?.sensitiveVisible ?? true
  const [activeSection, setActiveSection] =
    useState<AuditSectionKey>('exchange')
  const [searchQuery, setSearchQuery] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const announceTimerRef = useRef<number | null>(null)
  const prevBtnRef = useRef<HTMLButtonElement | null>(null)
  const nextBtnRef = useRef<HTMLButtonElement | null>(null)
  const wasOpenRef = useRef(false)
  const lastOpenedLogIdRef = useRef<number | null>(null)
  const previousLogIdRef = useRef<number | null>(null)

  const logId = props.log.log_id || props.log.id

  const announce = useCallback((message: string) => {
    setAnnouncement('')
    if (announceTimerRef.current !== null) {
      window.clearTimeout(announceTimerRef.current)
    }
    announceTimerRef.current = window.setTimeout(() => {
      setAnnouncement(message)
      announceTimerRef.current = window.setTimeout(() => {
        setAnnouncement('')
      }, 2000)
    }, 20)
  }, [])

  useEffect(() => {
    return () => {
      if (announceTimerRef.current !== null) {
        window.clearTimeout(announceTimerRef.current)
      }
    }
  }, [])

  // Preserve section/search when toggling Log Details <-> Audit Details for the same log (F10)
  useEffect(() => {
    if (props.open && !wasOpenRef.current) {
      if (lastOpenedLogIdRef.current !== logId) {
        setActiveSection('exchange')
        setSearchQuery('')
      }
      lastOpenedLogIdRef.current = logId
      previousLogIdRef.current = logId
    }
    wasOpenRef.current = props.open
  }, [logId, props.open])

  const {
    data: detail,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['log-audit', logId, props.isAdmin],
    enabled: props.open && Boolean(logId),
    meta: { errorToast: false },
    queryFn: async ({ signal }) => {
      const result = await getLogAuditDetail(logId, props.isAdmin, { signal })
      if (!result.success) {
        throw createServerError(result, t('Failed to load audit details'))
      }
      return result.data ?? null
    },
  })

  const payload = useMemo(
    () => parseLogAuditPayload(detail?.payload ?? ''),
    [detail?.payload]
  )
  const view = useMemo(() => {
    if (!payload) return null
    return buildAuditViewModel(payload, detail?.payload ?? '')
  }, [detail?.payload, payload])

  const curlResult = useMemo(
    () => (view ? buildGatewayCurl(view) : null),
    [view]
  )

  const auditLogs = props.auditLogs ?? EMPTY_AUDIT_LOGS
  const currentIndex = useMemo(
    () => auditLogs.findIndex((item) => (item.log_id || item.id) === logId),
    [auditLogs, logId]
  )
  const prevLog = currentIndex > 0 ? auditLogs[currentIndex - 1] : undefined
  const nextLog =
    currentIndex >= 0 && currentIndex < auditLogs.length - 1
      ? auditLogs[currentIndex + 1]
      : undefined
  const showLogPager =
    auditLogs.length > 1 && Boolean(props.onSelectLog) && currentIndex >= 0

  const hasMalformedPayload = Boolean(detail?.payload && !payload)

  // Announce accurate outcome + boundary status in a single message (prevents cache-hit overwrite) (F8)
  useEffect(() => {
    if (!props.open || isPending) return
    if (
      previousLogIdRef.current !== null &&
      previousLogIdRef.current !== logId
    ) {
      previousLogIdRef.current = logId
      lastOpenedLogIdRef.current = logId
      if (isError) {
        announce(t('Failed to load audit details'))
      } else if (hasMalformedPayload) {
        announce(t('Failed to parse audit payload'))
      } else if (!view) {
        announce(t('No audit details'))
      } else if (currentIndex >= 0 && auditLogs.length > 1) {
        const base = t('Loaded audit log {{current}} of {{total}}', {
          current: currentIndex + 1,
          total: auditLogs.length,
        })
        if (currentIndex === 0) {
          announce(`${base}. ${t('Reached the first audit log on this page')}`)
        } else if (currentIndex === auditLogs.length - 1) {
          announce(`${base}. ${t('Reached the last audit log on this page')}`)
        } else {
          announce(base)
        }
      }
    }
  }, [
    announce,
    auditLogs.length,
    currentIndex,
    hasMalformedPayload,
    isError,
    isPending,
    logId,
    props.open,
    t,
    view,
  ])

  // Preserve keyboard focus when stepping to first/last boundary before button disables (F2, F8)
  const handleSelectPrevLog = useCallback(() => {
    if (!prevLog || !props.onSelectLog) return
    const nextIndex = currentIndex - 1
    if (nextIndex === 0 && document.activeElement === prevBtnRef.current) {
      nextBtnRef.current?.focus()
    }
    props.onSelectLog(prevLog)
  }, [currentIndex, prevLog, props])

  const handleSelectNextLog = useCallback(() => {
    if (!nextLog || !props.onSelectLog) return
    const nextIndex = currentIndex + 1
    if (
      nextIndex === auditLogs.length - 1 &&
      document.activeElement === nextBtnRef.current
    ) {
      prevBtnRef.current?.focus()
    }
    props.onSelectLog(nextLog)
  }, [auditLogs.length, currentIndex, nextLog, props])

  useEffect(() => {
    if (!props.open || previewOpen || !showLogPager) {
      return
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (!event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if (event.code === 'BracketLeft' && prevLog) {
        event.preventDefault()
        handleSelectPrevLog()
      } else if (event.code === 'BracketRight' && nextLog) {
        event.preventDefault()
        handleSelectNextLog()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    handleSelectNextLog,
    handleSelectPrevLog,
    nextLog,
    prevLog,
    previewOpen,
    props.open,
    showLogPager,
  ])

  const other = useMemo(() => parseLogOther(props.log.other), [props.log.other])
  const logTypeConfig = getLogTypeConfig(props.log.type, other)
  const modelInfo = formatModelName(props.log)
  const displayModel =
    view?.payload.source?.original_model ||
    modelInfo.name ||
    props.log.model_name
  const upstreamModel =
    view?.payload.source?.upstream_model || modelInfo.actualModel
  const requestId = detail?.request_id || props.log.request_id
  const upstreamRequestId = props.log.upstream_request_id
  const isMac = useMemo(() => isMacPlatform(), [])
  const prevShortcutHint = isMac ? '⌥[' : 'Alt+['
  const nextShortcutHint = isMac ? '⌥]' : 'Alt+]'
  const transportLabel =
    view?.payload.source?.stream ||
    view?.payload.response?.type === 'stream' ||
    props.log.is_stream
      ? t('Stream')
      : t('Non-stream')
  const showLatency = isTimingLogType(props.log.type) || props.log.use_time > 0
  const reqBytesLabel = view
    ? formatByteCountDisplay(view.payload.request?.bytes, intlLocale)
    : ''
  const resBytesLabel = view
    ? formatByteCountDisplay(view.payload.response?.bytes, intlLocale)
    : ''
  const channelLabel = useMemo(() => {
    if (!props.isAdmin || props.log.channel <= 0) return ''
    if (!sensitiveVisible) return '••••'
    return props.log.channel_name
      ? `#${props.log.channel} ${props.log.channel_name}`
      : `#${props.log.channel}`
  }, [
    props.isAdmin,
    props.log.channel,
    props.log.channel_name,
    sensitiveVisible,
  ])
  const costLabel = useMemo(() => {
    if (!props.log.quota) return ''
    return sensitiveVisible ? formatLogQuota(props.log.quota) : '••••'
  }, [props.log.quota, sensitiveVisible])

  const showCurlSlot = isPending || Boolean(curlResult?.command)
  const isTruncatedCurl = Boolean(curlResult?.truncated)

  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent
        className={sideDrawerContentClassName(
          'max-w-none sm:max-w-[min(1160px,calc(100vw-2rem))] max-sm:[&_[data-slot=sheet-close]]:size-11'
        )}
      >
        <AuditAnnouncerContext.Provider value={announce}>
          <TooltipProvider delay={250}>
            <span className='sr-only' role='status' aria-live='polite'>
              {announcement}
            </span>

            <SheetHeader
              className={sideDrawerHeaderClassName(
                'gap-1.5 px-3 py-2 pr-16 sm:gap-2 sm:px-6 sm:py-3.5 sm:pr-12'
              )}
            >
              <div className='flex min-w-0 flex-wrap items-center justify-between gap-2'>
                <SheetTitle className='flex min-w-0 flex-wrap items-center gap-2 text-base'>
                  <FileSearch
                    className='text-muted-foreground size-4 shrink-0'
                    aria-hidden='true'
                  />
                  <span>{t('Audit Details')}</span>
                  {view && (
                    <Badge variant='secondary' className='text-xs'>
                      {t(view.protocolLabel)}
                    </Badge>
                  )}
                </SheetTitle>

                {/* Keep Prev/Next anchored rightmost and Copy cURL mounted with a single clear icon (F2, F7, F12) */}
                <div className='flex flex-wrap items-center gap-1.5'>
                  {props.onOpenDetails && (
                    <Button
                      type='button'
                      variant='outline'
                      size='sm'
                      className='h-7 gap-1.5 px-2.5 text-xs max-sm:min-h-11'
                      onClick={() => props.onOpenDetails?.(props.log)}
                    >
                      <FileText className='size-3.5' aria-hidden='true' />
                      {t('Log Details')}
                    </Button>
                  )}

                  {showCurlSlot && (
                    <AuditCopyButton
                      value={curlResult?.command ?? ''}
                      disabled={isPending || !curlResult?.command}
                      icon={
                        isTruncatedCurl ? (
                          <AlertTriangle
                            className='size-3.5 text-amber-700 dark:text-amber-300'
                            aria-hidden='true'
                          />
                        ) : (
                          <Terminal className='size-3.5' aria-hidden='true' />
                        )
                      }
                      className={
                        isTruncatedCurl
                          ? 'h-7 gap-1.5 border-amber-600/40 px-2.5 text-xs max-sm:min-h-11 dark:border-amber-400/40'
                          : 'h-7 gap-1.5 px-2.5 text-xs max-sm:min-h-11'
                      }
                      aria-label={
                        isTruncatedCurl
                          ? t('Copy cURL (Truncated)')
                          : t('Copy cURL')
                      }
                      tooltip={
                        isTruncatedCurl
                          ? t(
                              'Request body was truncated; copied cURL payload is incomplete'
                            )
                          : t('Copy cURL')
                      }
                      warningToastOnCopy={
                        isTruncatedCurl
                          ? t('Copied cURL, but the request body was truncated')
                          : undefined
                      }
                    >
                      <span>
                        {isTruncatedCurl
                          ? t('Copy cURL (Truncated)')
                          : t('Copy cURL')}
                      </span>
                    </AuditCopyButton>
                  )}

                  {showLogPager && (
                    <div className='border-border/70 inline-flex items-center rounded-md border'>
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              ref={prevBtnRef}
                              type='button'
                              variant='ghost'
                              size='icon'
                              className='size-7 rounded-r-none max-sm:size-11'
                              disabled={!prevLog}
                              aria-label={t('Previous audit log')}
                              onClick={handleSelectPrevLog}
                            />
                          }
                        >
                          <ChevronLeft
                            className='size-3.5'
                            aria-hidden='true'
                          />
                        </TooltipTrigger>
                        <TooltipContent>
                          {t('Previous audit log (current page)')}{' '}
                          <kbd className='bg-muted text-foreground ml-1 rounded px-1 font-mono text-xs'>
                            {prevShortcutHint}
                          </kbd>
                        </TooltipContent>
                      </Tooltip>
                      <span className='text-muted-foreground border-border/70 border-x px-2 font-mono text-xs tabular-nums'>
                        {`${currentIndex + 1}/${auditLogs.length}`}
                      </span>
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              ref={nextBtnRef}
                              type='button'
                              variant='ghost'
                              size='icon'
                              className='size-7 rounded-l-none max-sm:size-11'
                              disabled={!nextLog}
                              aria-label={t('Next audit log')}
                              onClick={handleSelectNextLog}
                            />
                          }
                        >
                          <ChevronRight
                            className='size-3.5'
                            aria-hidden='true'
                          />
                        </TooltipTrigger>
                        <TooltipContent>
                          {t('Next audit log (current page)')}{' '}
                          <kbd className='bg-muted text-foreground ml-1 rounded px-1 font-mono text-xs'>
                            {nextShortcutHint}
                          </kbd>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  )}
                </div>
              </div>

              {/* Tier 1: Primary operational anchor */}
              <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs'>
                <StatusBadge
                  label={t(logTypeConfig.label)}
                  variant={logTypeConfig.color as StatusVariant}
                  copyable={false}
                  showDot
                  className='h-5 px-0 text-xs'
                />
                {displayModel && (
                  <span className='text-foreground inline-flex max-w-full min-w-0 items-center gap-1 font-mono font-medium'>
                    <span className='truncate'>{displayModel}</span>
                    {upstreamModel && upstreamModel !== displayModel && (
                      <span className='text-muted-foreground truncate font-normal'>
                        → {upstreamModel}
                      </span>
                    )}
                  </span>
                )}
                {showLatency && (
                  <span className='text-muted-foreground tabular-nums'>
                    {formatUseTime(props.log.use_time)}
                  </span>
                )}
                <span className='text-muted-foreground'>{transportLabel}</span>
              </div>

              {/* Compact mobile identity anchor so time & copyable Request ID remain visible even on errors (F5) */}
              {(requestId || props.log.created_at > 0) && (
                <div className='text-muted-foreground flex min-w-0 items-center gap-2 text-xs sm:hidden'>
                  {requestId && (
                    <InlineCopyChip
                      label={requestId}
                      copyValue={requestId}
                      ariaLabel={t('Copy Request ID')}
                      className='min-h-8 max-w-44 py-0'
                    />
                  )}
                  {props.log.created_at > 0 && (
                    <span className='truncate tabular-nums'>
                      {formatTimestampToDate(props.log.created_at)}
                    </span>
                  )}
                </div>
              )}

              {/* Tier 2: Secondary identifiers, gateway attribution & payload volume (desktop) */}
              <div className='text-muted-foreground hidden min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:flex'>
                {requestId && (
                  <InlineCopyChip
                    label={requestId}
                    copyValue={requestId}
                    ariaLabel={t('Copy Request ID')}
                    className='max-w-52'
                  />
                )}
                {upstreamRequestId && (
                  <InlineCopyChip
                    label={`${t('Upstream Request ID')}: ${upstreamRequestId}`}
                    copyValue={upstreamRequestId}
                    ariaLabel={t('Copy {{field}}', {
                      field: t('Upstream Request ID'),
                    })}
                    className='max-w-60'
                  />
                )}
                {channelLabel && (
                  <span className='truncate font-mono'>
                    {t('Channel')}: {channelLabel}
                  </span>
                )}
                {costLabel && (
                  <span className='font-mono tabular-nums'>
                    {t('Cost')}: {costLabel}
                  </span>
                )}
                {props.log.created_at > 0 && (
                  <span className='tabular-nums'>
                    {formatTimestampToDate(props.log.created_at)}
                  </span>
                )}
                {(reqBytesLabel || resBytesLabel) && (
                  <span className='font-mono tabular-nums'>
                    {[
                      reqBytesLabel ? `↑ ${reqBytesLabel}` : '',
                      resBytesLabel ? `↓ ${resBytesLabel}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </div>

              <SheetDescription className='sr-only'>
                {t('Request and response audit details')}
              </SheetDescription>
            </SheetHeader>

            {!sensitiveVisible && (
              <div className='border-border/70 bg-muted/40 text-muted-foreground flex items-center gap-2 border-b px-3 py-1.5 text-xs sm:px-6'>
                <EyeOff className='size-3.5 shrink-0' aria-hidden='true' />
                <span>
                  {t(
                    'Privacy mode masks channel and cost only; request and response payloads remain visible.'
                  )}
                </span>
              </div>
            )}

            {view && <AuditWarningsBanner warnings={view.warnings} />}

            <div className='flex min-h-0 flex-1 flex-col overflow-hidden'>
              {isPending && <AuditLoadingSkeleton />}

              {!isPending && isError && (
                <div className='flex min-h-0 flex-1 items-center justify-center p-6'>
                  <ErrorState
                    title={t('Failed to load audit details')}
                    description={getServerErrorMessage(
                      error,
                      t('Failed to load audit details')
                    )}
                    onRetry={() => void refetch()}
                  />
                </div>
              )}

              {!isPending && !isError && hasMalformedPayload && detail && (
                <div className='flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6'>
                  <ErrorState
                    className='min-h-0 py-6'
                    title={t('Failed to parse audit payload')}
                    description={t(
                      'The stored audit payload could not be parsed as JSON. You can copy or inspect the raw text below.'
                    )}
                    action={
                      <AuditCopyButton
                        value={detail.payload}
                        tooltip={t('Copy Raw')}
                      >
                        {t('Copy Raw')}
                      </AuditCopyButton>
                    }
                  />
                  <RawEventDebugBlock
                    title='Raw Audit Payload'
                    value={detail.payload}
                  />
                </div>
              )}

              {!isPending && !isError && view && (
                <AuditDrawerBody
                  key={logId}
                  view={view}
                  requestId={requestId}
                  upstreamRequestId={upstreamRequestId}
                  createdAt={props.log.created_at}
                  channelLabel={channelLabel || undefined}
                  costLabel={costLabel || undefined}
                  activeSection={activeSection}
                  searchQuery={searchQuery}
                  previewOpen={previewOpen}
                  onSearchChange={setSearchQuery}
                  onSelectSection={setActiveSection}
                  onPreviewOpenChange={setPreviewOpen}
                />
              )}

              {!isPending && !isError && !view && !hasMalformedPayload && (
                <div className='flex min-h-0 flex-1 items-center justify-center p-6'>
                  <EmptyState
                    icon={FileSearch}
                    title={t('No audit details')}
                    description={t(
                      'Audit capture may be disabled, expired past retention, or unavailable for this log type.'
                    )}
                  />
                </div>
              )}
            </div>
          </TooltipProvider>
        </AuditAnnouncerContext.Provider>
      </SheetContent>
    </Sheet>
  )
}

function findElementById(
  container: HTMLElement,
  targetId: string
): HTMLElement | null {
  if (!targetId) return null
  if (container.id === targetId) return container

  const elements = container.querySelectorAll<HTMLElement>('[id]')
  for (const element of elements) {
    if (element.id === targetId) return element
  }
  return null
}
