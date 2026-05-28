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
import { ChevronDown, ListTree, Search, X } from 'lucide-react'
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

import {
  EMPTY_NAV_CHILDREN,
  type AuditNavChildItem,
  type AuditNavItem,
  type AuditSectionKey,
  type MobileToolMode,
} from './types'

function groupNavChildren(
  children: AuditNavChildItem[]
): Array<{ group: string; items: AuditNavChildItem[] }> {
  const groups: Array<{ group: string; items: AuditNavChildItem[] }> = []
  for (const child of children) {
    const existing = groups.find((entry) => entry.group === child.group)
    if (existing) {
      existing.items.push(child)
    } else {
      groups.push({ group: child.group, items: [child] })
    }
  }
  return groups
}

export function AuditSectionNav(props: {
  activeSection: AuditSectionKey
  highlightedTargetId?: string
  items: AuditNavItem[]
  searchQuery: string
  searchInputRef: RefObject<HTMLInputElement | null>
  mobileToolMode: MobileToolMode
  onMobileToolModeChange: (mode: MobileToolMode) => void
  onSearchChange: (value: string) => void
  onSelectSection: (section: AuditSectionKey) => void
  onJumpToItem: (section: AuditSectionKey, targetId: string) => void
}) {
  const { t } = useTranslation()
  const [outlineExpanded, setOutlineExpanded] = useState(true)
  const desktopOutlineRef = useRef<HTMLDivElement | null>(null)
  const mobileJumpTriggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    setOutlineExpanded(true)
  }, [props.activeSection])

  // Keep active desktop outline item scrolled into view as main pane scrolls (F10)
  useEffect(() => {
    const container = desktopOutlineRef.current
    if (!container || !props.highlightedTargetId) return
    const activeButton = container.querySelector<HTMLElement>(
      '[data-audit-outline-active="true"]'
    )
    activeButton?.scrollIntoView?.({ block: 'nearest' })
  }, [props.highlightedTargetId, props.activeSection, outlineExpanded])

  function handleSelectSection(section: AuditSectionKey) {
    props.onSelectSection(section)
    setOutlineExpanded(true)
  }

  const isSearching = props.searchQuery.trim().length > 0
  const activeNav = props.items.find((item) => item.key === props.activeSection)
  const activeChildren = activeNav?.children ?? EMPTY_NAV_CHILDREN
  const groupedActiveChildren = useMemo(
    () => groupNavChildren(activeChildren),
    [activeChildren]
  )
  const mobileSelectItems = useMemo(
    () =>
      activeChildren.map((child) => ({
        value: child.targetId,
        label: child.label,
      })),
    [activeChildren]
  )
  const activeChild = useMemo(
    () =>
      activeChildren.find(
        (child) => child.targetId === props.highlightedTargetId
      ),
    [activeChildren, props.highlightedTargetId]
  )
  const isMobileSearchOpen = props.mobileToolMode === 'search'
  const isMobileJumpOpen =
    props.mobileToolMode === 'jump' && activeChildren.length > 0

  return (
    <nav
      aria-label={t('Audit sections')}
      className='border-border/70 bg-muted/20 flex min-h-0 min-w-0 flex-col gap-2 border-b px-3 py-2 sm:px-4 sm:py-2.5 lg:border-r lg:border-b-0 lg:bg-transparent lg:px-3 lg:py-4'
    >
      {/* Mobile & tablet strip (< lg): fade hint on horizontal overflow + labeled Filter / Jump buttons (F5, F6, F12) */}
      <div className='order-1 flex flex-col gap-1.5 lg:hidden'>
        <div className='flex items-center gap-1.5'>
          <div className='relative min-w-0 flex-1'>
            <div className='flex gap-1 overflow-x-auto pr-5 pb-0.5'>
              {props.items.map((section) => {
                const active = props.activeSection === section.key
                const Icon = section.icon
                const badgeCount = section.matchCount ?? section.count
                const showZero = isSearching && section.matchCount === 0
                return (
                  <Button
                    key={section.key}
                    type='button'
                    aria-current={active ? 'page' : undefined}
                    variant={active ? 'secondary' : 'ghost'}
                    size='sm'
                    className={cn(
                      'h-8 shrink-0 gap-1.5 px-2.5 text-xs whitespace-nowrap max-sm:min-h-11',
                      active && 'font-semibold',
                      showZero && !active && 'text-muted-foreground'
                    )}
                    onClick={() => handleSelectSection(section.key)}
                  >
                    <Icon className='size-3.5 shrink-0' aria-hidden='true' />
                    <span>{t(section.label)}</span>
                    {typeof badgeCount === 'number' &&
                      (isSearching || badgeCount > 0) && (
                        <Badge
                          variant={
                            section.matchCount !== undefined &&
                            section.matchCount > 0
                              ? 'default'
                              : 'outline'
                          }
                          className='h-4 px-1 font-mono text-xs tabular-nums'
                        >
                          {badgeCount}
                        </Badge>
                      )}
                  </Button>
                )
              })}
            </div>
            <div
              aria-hidden='true'
              className='from-muted/90 pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l to-transparent'
            />
          </div>
          <Button
            type='button'
            variant={
              isMobileSearchOpen || isSearching ? 'secondary' : 'outline'
            }
            size='sm'
            className='relative h-8 shrink-0 gap-1 px-2 text-xs max-sm:min-h-11'
            aria-expanded={isMobileSearchOpen}
            aria-label={t('Filter audit content')}
            onClick={() => {
              const nextMode: MobileToolMode = isMobileSearchOpen
                ? 'closed'
                : 'search'
              props.onMobileToolModeChange(nextMode)
              if (nextMode === 'search') {
                window.setTimeout(
                  () => props.searchInputRef.current?.focus(),
                  0
                )
              }
            }}
          >
            <Search className='size-3.5 shrink-0' aria-hidden='true' />
            <span>{t('Filter')}</span>
          </Button>
          {activeChildren.length > 0 && (
            <Button
              type='button'
              variant={isMobileJumpOpen ? 'secondary' : 'outline'}
              size='sm'
              className='h-8 shrink-0 gap-1 px-2 text-xs max-sm:min-h-11'
              aria-expanded={isMobileJumpOpen}
              aria-label={t('Jump to item')}
              onClick={() => {
                const nextMode: MobileToolMode = isMobileJumpOpen
                  ? 'closed'
                  : 'jump'
                props.onMobileToolModeChange(nextMode)
                if (nextMode === 'jump') {
                  window.setTimeout(
                    () => mobileJumpTriggerRef.current?.focus(),
                    0
                  )
                }
              }}
            >
              <ListTree className='size-3.5 shrink-0' aria-hidden='true' />
              <span>{t('Jump')}</span>
            </Button>
          )}
        </div>

        {/* Keep active filter visible on < lg even when search panel is collapsed (F4) */}
        {isSearching && !isMobileSearchOpen && (
          <div className='bg-background/80 border-border/70 flex items-center justify-between gap-2 rounded-md border px-2.5 py-1 text-xs'>
            <button
              type='button'
              onClick={() => {
                props.onMobileToolModeChange('search')
                window.setTimeout(
                  () => props.searchInputRef.current?.focus(),
                  0
                )
              }}
              className='text-muted-foreground hover:text-foreground flex min-w-0 flex-1 items-center gap-1.5 text-left max-sm:min-h-9'
            >
              <Search className='size-3.5 shrink-0' aria-hidden='true' />
              <span className='truncate'>
                {t('Filtering by "{{query}}"', {
                  query: props.searchQuery.trim(),
                })}
              </span>
            </button>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              className='h-6 shrink-0 px-2 text-xs max-sm:min-h-9'
              onClick={() => props.onSearchChange('')}
            >
              {t('Clear')}
            </Button>
          </div>
        )}
      </div>

      {/* Single shared search field: below strip on < lg (order-2), top of sidebar on lg+ (lg:order-1) */}
      <div
        className={cn(
          'order-2 flex shrink-0 flex-col gap-1.5 lg:order-1',
          !isMobileSearchOpen && 'hidden lg:flex'
        )}
      >
        <div className='relative'>
          <Search
            className='text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2'
            aria-hidden='true'
          />
          <Input
            ref={props.searchInputRef}
            type='search'
            value={props.searchQuery}
            onChange={(event) => props.onSearchChange(event.target.value)}
            onKeyDown={(event) => {
              // Escape clears query or blurs input without bubbling up to close the drawer (F4)
              if (event.key !== 'Escape') return
              event.preventDefault()
              event.stopPropagation()
              event.nativeEvent.stopImmediatePropagation()
              if (props.searchQuery) {
                props.onSearchChange('')
              } else {
                event.currentTarget.blur()
                if (isMobileSearchOpen) {
                  props.onMobileToolModeChange('closed')
                }
              }
            }}
            placeholder={t('Filter messages, tools, fields...')}
            aria-label={t('Filter messages, tools, fields...')}
            className='h-8 pr-8 pl-8 text-xs max-sm:h-11'
          />
          {props.searchQuery ? (
            <button
              type='button'
              onClick={() => props.onSearchChange('')}
              aria-label={t('Clear search')}
              className='text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute top-1/2 right-1 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:outline-none max-sm:size-11'
            >
              <X className='size-3.5' aria-hidden='true' />
            </button>
          ) : (
            <kbd
              aria-hidden='true'
              className='text-muted-foreground border-border/70 bg-muted/60 pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border px-1 font-mono text-[10px] lg:inline-flex'
            >
              /
            </kbd>
          )}
        </div>
      </div>

      {/* Mobile jump selector: only rendered when mobileToolMode === 'jump' (F3) */}
      {isMobileJumpOpen && (
        <div className='order-2 lg:hidden'>
          <Select
            items={mobileSelectItems}
            value={props.highlightedTargetId ?? ''}
            onValueChange={(targetId) => {
              if (!targetId) return
              props.onJumpToItem(props.activeSection, targetId)
              props.onMobileToolModeChange('closed')
            }}
          >
            <SelectTrigger
              ref={mobileJumpTriggerRef}
              size='sm'
              className='w-full text-xs max-sm:h-11'
              aria-label={t('Jump to item')}
            >
              <SelectValue className='min-w-0'>
                <span className='truncate'>
                  {activeChild?.label ?? t('Jump to item')}
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {groupedActiveChildren.map((entry) => (
                <SelectGroup key={entry.group}>
                  <SelectLabel>{entry.group}</SelectLabel>
                  {entry.items.map((child) => (
                    <SelectItem
                      key={child.id}
                      value={child.targetId}
                      onClick={() => {
                        if (child.targetId === props.highlightedTargetId) {
                          props.onJumpToItem(
                            props.activeSection,
                            child.targetId
                          )
                          props.onMobileToolModeChange('closed')
                        }
                      }}
                    >
                      <span className='truncate'>{child.label}</span>
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Desktop navigation (lg+): pinned 4 sections + dedicated scrollable outline below */}
      <div className='order-3 hidden min-h-0 flex-1 flex-col gap-2 lg:order-2 lg:flex'>
        <div className='border-border/70 flex shrink-0 flex-col gap-1 border-b pb-2.5'>
          {props.items.map((section) => {
            const active = props.activeSection === section.key
            const Icon = section.icon
            const hasChildren = (section.children?.length ?? 0) > 0
            const badgeCount = section.matchCount ?? section.count
            const showZero = isSearching && section.matchCount === 0

            return (
              <div key={section.key} className='flex items-center gap-0.5'>
                <Button
                  type='button'
                  variant={active ? 'secondary' : 'ghost'}
                  size='sm'
                  className={cn(
                    'h-9 min-w-0 flex-1 justify-start gap-2 px-2.5 text-xs',
                    active && 'font-semibold',
                    showZero && !active && 'text-muted-foreground'
                  )}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => handleSelectSection(section.key)}
                >
                  <Icon className='size-4 shrink-0' aria-hidden='true' />
                  <span className='min-w-0 flex-1 truncate text-left'>
                    {t(section.label)}
                  </span>
                  {typeof badgeCount === 'number' &&
                    (isSearching || badgeCount > 0) && (
                      <Badge
                        variant={
                          section.matchCount !== undefined &&
                          section.matchCount > 0
                            ? 'default'
                            : 'outline'
                        }
                        className='h-5 shrink-0 px-1.5 font-mono text-xs tabular-nums'
                      >
                        {badgeCount}
                      </Badge>
                    )}
                </Button>
                {active && hasChildren && (
                  <Button
                    type='button'
                    variant='ghost'
                    size='icon'
                    className='size-8 shrink-0'
                    aria-expanded={outlineExpanded}
                    aria-label={t('Toggle {{section}} items', {
                      section: t(section.label),
                    })}
                    onClick={() => setOutlineExpanded((prev) => !prev)}
                  >
                    <ChevronDown
                      className={cn(
                        'size-3.5 transition-transform',
                        !outlineExpanded && '-rotate-90'
                      )}
                      aria-hidden='true'
                    />
                  </Button>
                )}
              </div>
            )
          })}
        </div>

        {activeChildren.length > 0 && outlineExpanded && (
          <div
            ref={desktopOutlineRef}
            className='min-h-0 flex-1 overflow-y-auto pr-0.5'
          >
            <div className='flex flex-col gap-1.5'>
              {groupedActiveChildren.map((entry) => (
                <div key={entry.group} className='flex flex-col gap-0.5'>
                  {groupedActiveChildren.length > 1 && (
                    <div className='text-muted-foreground px-2 pt-1 text-xs font-medium'>
                      {entry.group}
                    </div>
                  )}
                  {entry.items.map((child) => {
                    const childActive =
                      props.highlightedTargetId === child.targetId
                    return (
                      <Button
                        key={child.id}
                        type='button'
                        data-audit-outline-active={
                          childActive ? 'true' : undefined
                        }
                        variant={childActive ? 'secondary' : 'ghost'}
                        size='sm'
                        className={cn(
                          'h-auto min-h-8 w-full justify-start px-2 py-1.5 text-left',
                          childActive && 'font-medium'
                        )}
                        aria-current={childActive ? 'location' : undefined}
                        onClick={() =>
                          props.onJumpToItem(child.section, child.targetId)
                        }
                      >
                        <span className='min-w-0 flex-1'>
                          <span className='block truncate text-xs'>
                            {child.label}
                          </span>
                          {child.description && (
                            <span className='text-muted-foreground mt-0.5 block truncate text-xs font-normal'>
                              {child.description}
                            </span>
                          )}
                        </span>
                      </Button>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </nav>
  )
}
