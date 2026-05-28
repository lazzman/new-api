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
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  RotateCcw,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { toIntlLocale } from '@/i18n/languages'
import { cn } from '@/lib/utils'

import {
  createObjectUrlFromDataImage,
  formatPreviewImageSource,
  getDataImageExtension,
  withStableKeys,
} from '../../../lib/audit-dialog-utils'
import type {
  AuditPreviewImage,
  AuditPreviewItem,
} from '../../../lib/audit-preview'
import { AuditCopyButton } from './audit-primitives'
import type { AuditImagePreviewState, PreviewOpenHandler } from './types'

export function AuditImageCard(props: {
  image: AuditPreviewImage
  index: number
  label?: string
  typeBadge?: string
  compact?: boolean
  onClick?: () => void
}) {
  const { t, i18n } = useTranslation()
  const intlLocale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const isDataImage = props.image.url.startsWith('data:image/')
  const [failed, setFailed] = useState(false)
  const [retryCount, setRetryCount] = useState(0)
  const [objectUrl, setObjectUrl] = useState<string>()

  useEffect(() => {
    setFailed(false)
    setObjectUrl(undefined)
    if (!isDataImage) return

    try {
      const url = createObjectUrlFromDataImage(props.image.url)
      setObjectUrl(url)
      return () => URL.revokeObjectURL(url)
    } catch {
      setFailed(true)
    }
  }, [isDataImage, props.image.url, retryCount])

  // Avoid decoding raw base64 on frame 1 before blob: URL is ready (F10)
  const imageSrc = isDataImage ? objectUrl : props.image.url
  const frameClassName = props.compact
    ? 'h-48 w-full'
    : 'max-h-[40vh] min-h-36 w-full'

  let imageNode: React.ReactNode
  if (failed) {
    imageNode = (
      <div className='text-muted-foreground flex h-full min-h-32 flex-col items-center justify-center gap-2 p-3 text-center text-xs'>
        <span>{t('Failed to load image')}</span>
        {!isDataImage && (
          <span className='text-muted-foreground/80 max-w-xs'>
            {t(
              'The remote URL may have expired or blocked cross-origin access.'
            )}
          </span>
        )}
        <Button
          type='button'
          variant='outline'
          size='sm'
          className='h-7 gap-1 px-2 text-xs max-sm:min-h-11'
          onClick={(event) => {
            event.stopPropagation()
            setFailed(false)
            setRetryCount((count) => count + 1)
          }}
        >
          <RotateCcw className='size-3' aria-hidden='true' />
          {t('Retry')}
        </Button>
      </div>
    )
  } else if (!imageSrc) {
    imageNode = <Skeleton className='h-full min-h-32 w-full rounded-none' />
  } else {
    imageNode = (
      <img
        key={retryCount}
        src={imageSrc}
        alt={
          props.image.alt?.trim() ||
          props.label ||
          `${t('Image')} #${props.index + 1}`
        }
        className={cn(
          'max-w-full object-contain',
          props.compact ? 'h-full' : 'max-h-[40vh]'
        )}
        onError={() => setFailed(true)}
      />
    )
  }

  return (
    <div className='border-border/70 bg-muted/20 flex min-w-0 flex-col gap-2 rounded-md border p-2.5'>
      <div className='flex min-w-0 flex-wrap items-center gap-1.5'>
        <Badge variant='secondary' className='text-xs'>
          {props.label ?? t('Image')}
        </Badge>
        {props.typeBadge && (
          <Badge variant='outline' className='font-mono text-xs'>
            {props.typeBadge}
          </Badge>
        )}
        <span className='text-muted-foreground min-w-0 flex-1 truncate font-mono text-xs'>
          {formatPreviewImageSource(props.image, intlLocale)}
        </span>
      </div>
      {/* Avoid nesting Retry <Button> inside outer preview <button> when image failed (F1) */}
      {props.onClick && !failed ? (
        <button
          type='button'
          className={cn(
            'bg-background/80 border-border/70 focus-visible:ring-ring flex cursor-pointer items-center justify-center overflow-hidden rounded-md border p-0 focus-visible:ring-2 focus-visible:outline-none',
            frameClassName
          )}
          onClick={props.onClick}
          aria-label={t('Preview image {{index}}', { index: props.index + 1 })}
        >
          {imageNode}
        </button>
      ) : (
        <div
          className={cn(
            'bg-background/80 border-border/70 flex items-center justify-center overflow-hidden rounded-md border',
            frameClassName
          )}
        >
          {imageNode}
        </div>
      )}
    </div>
  )
}

export function InlineImageGrid(props: {
  images: AuditPreviewImage[]
  itemId: string
  className?: string
  onPreviewOpen?: PreviewOpenHandler
}) {
  const { t } = useTranslation()
  const previewItem = useMemo<AuditPreviewItem | undefined>(() => {
    if (props.images.length === 0) return undefined
    return {
      id: props.itemId,
      kind: 'image',
      label: 'Image Preview',
      images: props.images,
    }
  }, [props.images, props.itemId])

  if (props.images.length === 0) return null

  const keyedImages = withStableKeys(
    props.images,
    (image) => `${image.id}:${image.source}`
  )
  const isMulti = keyedImages.length > 1

  return (
    <div
      className={cn(
        'grid gap-3',
        isMulti && 'sm:grid-cols-2 lg:grid-cols-3',
        props.className
      )}
    >
      {keyedImages.map(({ key, item: image, order }) => (
        <AuditImageCard
          key={key}
          image={image}
          index={order}
          compact={isMulti}
          label={`${t('Image')} #${order + 1}`}
          onClick={
            previewItem && props.onPreviewOpen
              ? () => props.onPreviewOpen?.(previewItem, order)
              : undefined
          }
        />
      ))}
    </div>
  )
}

export function AuditImagePreviewDialog(props: {
  state: NonNullable<AuditImagePreviewState>
  onOpenChange: (open: boolean) => void
  onImageIndexChange: (index: number) => void
}) {
  const { t, i18n } = useTranslation()
  const intlLocale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const images = props.state.item.images ?? []
  const imageIndex = Math.min(
    Math.max(0, props.state.imageIndex),
    Math.max(0, images.length - 1)
  )
  const image = images[imageIndex]
  const isDataImage = Boolean(image?.url?.startsWith('data:image/'))
  const [isLoading, setIsLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [retryCount, setRetryCount] = useState(0)
  const [objectUrl, setObjectUrl] = useState<string>()

  useEffect(() => {
    setIsLoading(true)
    setFailed(false)
    setObjectUrl(undefined)
    if (!image?.url || !isDataImage) return

    try {
      const url = createObjectUrlFromDataImage(image.url)
      setObjectUrl(url)
      return () => URL.revokeObjectURL(url)
    } catch {
      setIsLoading(false)
      setFailed(true)
    }
  }, [image?.url, isDataImage, retryCount])

  const stepPrev = useCallback(() => {
    if (images.length <= 1) return
    props.onImageIndexChange((imageIndex - 1 + images.length) % images.length)
  }, [imageIndex, images.length, props])

  const stepNext = useCallback(() => {
    if (images.length <= 1) return
    props.onImageIndexChange((imageIndex + 1) % images.length)
  }, [imageIndex, images.length, props])

  useEffect(() => {
    if (images.length <= 1) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        stepPrev()
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        stepNext()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [images.length, stepNext, stepPrev])

  if (!image) return null

  const imageSrc = isDataImage ? objectUrl : image.url
  const downloadFilename = `audit-image-${imageIndex + 1}.${getDataImageExtension(image.url)}`

  return (
    <Dialog
      open
      onOpenChange={props.onOpenChange}
      title={t('Image Preview')}
      description={formatPreviewImageSource(image, intlLocale)}
      descriptionClassName='line-clamp-2 pr-8 font-mono text-xs break-all'
      contentClassName='sm:max-w-4xl'
      contentHeight='auto'
      footer={
        <div className='flex w-full flex-wrap items-center justify-between gap-2'>
          <div className='flex items-center gap-1.5'>
            {images.length > 1 && (
              <>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type='button'
                        variant='outline'
                        size='icon'
                        className='size-8 max-sm:size-11'
                        aria-label={t('Previous image')}
                        onClick={stepPrev}
                      />
                    }
                  >
                    <ChevronLeft className='size-4' aria-hidden='true' />
                  </TooltipTrigger>
                  <TooltipContent>
                    {t('Previous image')}{' '}
                    <kbd className='bg-muted text-foreground ml-1 rounded px-1 font-mono text-xs'>
                      ←
                    </kbd>
                  </TooltipContent>
                </Tooltip>
                <span
                  aria-live='polite'
                  aria-atomic='true'
                  className='text-muted-foreground min-w-12 text-center font-mono text-xs tabular-nums'
                >
                  {imageIndex + 1} / {images.length}
                </span>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type='button'
                        variant='outline'
                        size='icon'
                        className='size-8 max-sm:size-11'
                        aria-label={t('Next image')}
                        onClick={stepNext}
                      />
                    }
                  >
                    <ChevronRight className='size-4' aria-hidden='true' />
                  </TooltipTrigger>
                  <TooltipContent>
                    {t('Next image')}{' '}
                    <kbd className='bg-muted text-foreground ml-1 rounded px-1 font-mono text-xs'>
                      →
                    </kbd>
                  </TooltipContent>
                </Tooltip>
              </>
            )}
          </div>
          <div className='flex flex-wrap items-center gap-2'>
            <AuditCopyButton
              value={image.url}
              className='max-sm:min-h-11'
              tooltip={isDataImage ? t('Copy Data URI') : t('Copy URL')}
            >
              {isDataImage ? t('Copy Data URI') : t('Copy URL')}
            </AuditCopyButton>
            {isDataImage ? (
              !failed &&
              imageSrc && (
                <Button
                  variant='outline'
                  size='sm'
                  className='max-sm:min-h-11'
                  render={<a href={imageSrc} download={downloadFilename} />}
                >
                  <Download className='size-3.5' aria-hidden='true' />
                  {t('Download')}
                </Button>
              )
            ) : (
              <Button
                variant='outline'
                size='sm'
                className='max-sm:min-h-11'
                render={
                  <a
                    href={image.url}
                    target='_blank'
                    rel='noopener noreferrer'
                  />
                }
              >
                <ExternalLink className='size-3.5' aria-hidden='true' />
                {t('Open')}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className='flex min-h-0 flex-col gap-3'>
        {images.length > 1 && (
          <div className='flex gap-1.5 overflow-x-auto pb-0.5'>
            {withStableKeys(
              images,
              (candidate) => `${candidate.id}:${candidate.source}`
            ).map(({ key, order }) => (
              <Button
                key={key}
                type='button'
                variant={order === imageIndex ? 'secondary' : 'outline'}
                size='sm'
                aria-pressed={order === imageIndex}
                className='h-7 shrink-0 px-2 text-xs max-sm:min-h-11'
                onClick={() => props.onImageIndexChange(order)}
              >
                {t('Image')} #{order + 1}
              </Button>
            ))}
          </div>
        )}
        <div className='bg-muted/40 border-border/70 relative flex max-h-[55vh] min-h-64 items-center justify-center overflow-hidden rounded-md border'>
          {(isLoading || !imageSrc) && !failed && (
            <Skeleton className='absolute inset-0 h-full w-full rounded-none' />
          )}
          {!failed ? (
            imageSrc && (
              <img
                key={retryCount}
                src={imageSrc}
                alt={
                  image.alt?.trim() ||
                  (images.length > 1
                    ? `${t('Image')} #${imageIndex + 1}`
                    : t('Image Preview'))
                }
                className={cn(
                  'max-h-[55vh] max-w-full object-contain transition-opacity',
                  isLoading ? 'opacity-0' : 'opacity-100'
                )}
                onLoad={() => setIsLoading(false)}
                onError={() => {
                  setIsLoading(false)
                  setFailed(true)
                }}
              />
            )
          ) : (
            <div className='text-muted-foreground flex min-h-64 flex-col items-center justify-center gap-2.5 p-4 text-center text-sm'>
              <span>{t('Failed to load image')}</span>
              {!isDataImage && (
                <span className='text-muted-foreground/80 max-w-md text-xs'>
                  {t(
                    'The remote URL may have expired or blocked cross-origin access.'
                  )}
                </span>
              )}
              <Button
                type='button'
                variant='outline'
                size='sm'
                className='gap-1.5 max-sm:min-h-11'
                onClick={() => {
                  setFailed(false)
                  setIsLoading(true)
                  setRetryCount((count) => count + 1)
                }}
              >
                <RotateCcw className='size-3.5' aria-hidden='true' />
                {t('Retry')}
              </Button>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  )
}
