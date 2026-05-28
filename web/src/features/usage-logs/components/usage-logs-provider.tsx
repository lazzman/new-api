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
/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import type { UsageLog } from '../data/schema'
import type { ChannelAffinityInfo } from '../types'

export type LogsViewScope = 'all' | 'self'
export type LogsViewAccess = 'self' | 'admin' | 'root'

export function resolveLogsViewAccess(
  role: number,
  viewScope: LogsViewScope
): LogsViewAccess {
  if (viewScope !== 'all' || role < ROLE.ADMIN) return 'self'
  return role === ROLE.SUPER_ADMIN ? 'root' : 'admin'
}

interface UsageLogsContextValue {
  selectedUserId: number | null
  setSelectedUserId: (userId: number | null) => void
  userInfoDialogOpen: boolean
  setUserInfoDialogOpen: (open: boolean) => void
  affinityTarget: ChannelAffinityInfo | null
  setAffinityTarget: (target: ChannelAffinityInfo | null) => void
  affinityDialogOpen: boolean
  setAffinityDialogOpen: (open: boolean) => void
  auditLog: UsageLog | null
  auditDialogOpen: boolean
  setAuditDialogOpen: (open: boolean) => void
  openAuditDialog: (log: UsageLog) => void
  auditLogs: UsageLog[]
  setAuditLogs: (logs: UsageLog[]) => void
  pageLogCount: number
  setPageLogCount: (count: number) => void
  onlyAudited: boolean
  setOnlyAudited: (onlyAudited: boolean) => void
  detailsLog: UsageLog | null
  detailsDialogOpen: boolean
  setDetailsDialogOpen: (open: boolean) => void
  openDetailsDialog: (log: UsageLog) => void
  sensitiveVisible: boolean
  setSensitiveVisible: (visible: boolean) => void
  viewScope: LogsViewScope
  setViewScope: (scope: LogsViewScope) => void
}

const UsageLogsContext = createContext<UsageLogsContextValue | undefined>(
  undefined
)

export function UsageLogsProvider({ children }: { children: ReactNode }) {
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null)
  const [userInfoDialogOpen, setUserInfoDialogOpen] = useState(false)
  const [affinityTarget, setAffinityTarget] =
    useState<ChannelAffinityInfo | null>(null)
  const [affinityDialogOpen, setAffinityDialogOpen] = useState(false)
  const [auditLog, setAuditLog] = useState<UsageLog | null>(null)
  const [auditDialogOpen, setAuditDialogOpen] = useState(false)
  const [auditLogs, setAuditLogs] = useState<UsageLog[]>([])
  const [pageLogCount, setPageLogCount] = useState(0)
  const [onlyAudited, setOnlyAudited] = useState(false)
  const [detailsLog, setDetailsLog] = useState<UsageLog | null>(null)
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false)
  const [sensitiveVisible, setSensitiveVisible] = useState(true)
  const [viewScope, setViewScope] = useState<LogsViewScope>('all')

  const openAuditDialog = useCallback((log: UsageLog) => {
    setAuditLog(log)
    setAuditDialogOpen(true)
  }, [])

  const openDetailsDialog = useCallback((log: UsageLog) => {
    setDetailsLog(log)
    setDetailsDialogOpen(true)
  }, [])

  const value = useMemo<UsageLogsContextValue>(
    () => ({
      selectedUserId,
      setSelectedUserId,
      userInfoDialogOpen,
      setUserInfoDialogOpen,
      affinityTarget,
      setAffinityTarget,
      affinityDialogOpen,
      setAffinityDialogOpen,
      auditLog,
      auditDialogOpen,
      setAuditDialogOpen,
      openAuditDialog,
      auditLogs,
      setAuditLogs,
      pageLogCount,
      setPageLogCount,
      onlyAudited,
      setOnlyAudited,
      detailsLog,
      detailsDialogOpen,
      setDetailsDialogOpen,
      openDetailsDialog,
      sensitiveVisible,
      setSensitiveVisible,
      viewScope,
      setViewScope,
    }),
    [
      selectedUserId,
      userInfoDialogOpen,
      affinityTarget,
      affinityDialogOpen,
      auditLog,
      auditDialogOpen,
      openAuditDialog,
      auditLogs,
      pageLogCount,
      onlyAudited,
      detailsLog,
      detailsDialogOpen,
      openDetailsDialog,
      sensitiveVisible,
      viewScope,
    ]
  )

  return (
    <UsageLogsContext.Provider value={value}>
      {children}
    </UsageLogsContext.Provider>
  )
}

export function useOptionalUsageLogsContext() {
  return useContext(UsageLogsContext)
}

export function useUsageLogsContext() {
  const context = useContext(UsageLogsContext)
  if (!context) {
    throw new Error('useUsageLogsContext must be used within UsageLogsProvider')
  }
  return context
}

/**
 * Resolves the effective admin scope for usage logs: whether the current
 * user is allowed to view all users' logs (`canManageScope`), and whether
 * their current view preference (`viewScope`) has that scope active
 * (`isAdminView`). Data fetching and admin-only UI should key off
 * `isAdminView` rather than raw role, so an admin who switches to "only
 * mine" is treated exactly like a regular user for that view.
 */
export function useLogsViewScope() {
  const role = useAuthStore((state) => state.auth.user?.role ?? ROLE.GUEST)
  const { viewScope, setViewScope } = useUsageLogsContext()
  const canManageScope = role >= ROLE.ADMIN
  const viewAccess = resolveLogsViewAccess(role, viewScope)
  const isAdminView = viewAccess !== 'self'
  const isRootView = viewAccess === 'root'

  return {
    canManageScope,
    viewScope,
    setViewScope,
    isAdminView,
    isRootView,
    viewAccess,
  }
}
