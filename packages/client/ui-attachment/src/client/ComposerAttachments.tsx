import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  ComposerAttachment, ComposerAttachmentsProps, ComposerFileAttachment, ComposerImageAttachment,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  FileTypeIcon, IconCloseFillRegular, IconRefreshOutlineRegular, IconWarningOutlineRegular, PluginArtworkTerminal, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { AttachmentRail } from '../AttachmentRail.tsx'
import type { AttachmentRailItem } from '../AttachmentRail.tsx'
import { DropOverlay } from '../DropOverlay.tsx'
import { FileCard } from '../FileCard.tsx'
import { ImageLightbox } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { attachmentRailLabels, dropOverlayLabels, fileCardLabels, lightboxLabels } from './labels.ts'
import { installDocumentDropEvents } from './drop-events.ts'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './ComposerAttachments.module.css'

/** Rail item retaining its browser-owned attachment for callbacks. */
interface ComposerRailItem extends AttachmentRailItem {
  attachment: ComposerAttachment
}

/** File transfer lookup injected by this attachment implementation. */
export interface ComposerAttachmentsInjected {
  readonly readFileDrag: (transfer: DataTransfer) => File | undefined
}

/** The owner share and locale seat the attachment rail reads from its slot props. */
type ComposerAttachmentsInput = Pick<ComposerAttachmentsProps,
  | 'attachments' | 'canAcceptDrop' | 'onAddFiles' | 'onRemoveAttachment' | 'uploads' | 'onRetryFile'
  | 'uploadFailureText' | 'dropLimits' | 't' | 'useDocumentPortal'>

/** Leaf filename shown on a pinned-reference card. */
function referenceName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1) || path
}

/** Pinned line range shown under the leaf filename. */
function referenceMeta(startLine?: number, endLine?: number): string | undefined {
  return startLine === undefined || endLine === undefined ? undefined : `${startLine}-${endLine}`
}

/** Compact chip for a pinned reference; it carries no upload state or byte size. */
function DraftChip({ icon, label, title, id, removeLabel, onRemoveAttachment }: {
  icon: ReactNode
  label: string
  title?: string | undefined
  id: ComposerAttachment['id']
  removeLabel: string
  onRemoveAttachment: ComposerAttachmentsInput['onRemoveAttachment']
}) {
  const remove = useCallback((): void => { onRemoveAttachment(id) }, [id, onRemoveAttachment])
  return (
    <span className={css.draftChip} title={title}>
      <span className={css.draftChipIcon} aria-hidden>{icon}</span>
      <span className={css.draftChipLabel}>{label}</span>
      <button type="button" className={css.draftChipRemove} aria-label={removeLabel} onClick={remove}>
        <IconCloseFillRegular size={12} />
      </button>
    </span>
  )
}

/** Rail cards render only uploads; pinned references and terminal selections use {@link DraftChip}. */
type ComposerRailCardAttachment = ComposerFileAttachment | ComposerImageAttachment

/** One rail item: the pending-file card, or the image thumbnail with its progress and removal. */
function ComposerRailCard({ attachment, uploads, t, uploadFailureText, onRemove, onRetry, onOpenPreview }: {
  readonly attachment: ComposerRailCardAttachment
  readonly uploads: ComposerAttachmentsInput['uploads']
  readonly t: ComposerAttachmentsInput['t']
  readonly uploadFailureText: ComposerAttachmentsInput['uploadFailureText']
  readonly onRemove: ComposerAttachmentsInput['onRemoveAttachment']
  readonly onRetry: ComposerAttachmentsInput['onRetryFile']
  readonly onOpenPreview: (attachment: ComposerImageAttachment) => void
}) {
  const remove = useCallback((): void => { onRemove(attachment.id) }, [attachment.id, onRemove])
  const retry = useCallback((): void => { onRetry(attachment.id) }, [attachment.id, onRetry])
  const upload = uploads[attachment.id]
  if (attachment.kind === 'file') {
    return (
      <FileCard
        name={attachment.file.name || t('file.label')}
        bytes={attachment.file.size}
        state={upload === undefined || upload.status === 'uploading'
          ? 'uploading'
          : upload.status === 'ready' ? 'ready' : 'error'}
        {...upload?.status === 'uploading' && upload.total !== undefined && upload.total > 0
          ? { progress: upload.loaded / upload.total }
          : {}}
        labels={fileCardLabels(t, attachment.file.name)}
        onRemove={remove}
        onRetry={retry}
      />
    )
  }
  // An uploading image shows its progress; a failed upload turns the thumbnail into its retry
  // control, except one the Host refused, which explains why and leaves removal as the way out.
  // The refusal is the only explanation of its warning, so a tap or click also pins it.
  const name = attachment.file.name || t('image.pending')
  const refusal = upload?.status === 'error' && upload.reason !== undefined
    ? uploadFailureText(upload.reason)
    : undefined
  return (
    <div className={css.imageItem}>
      {refusal !== undefined
        ? (
          <Tooltip label={refusal} side="top" delayMs={300} portal openOnClick>
            <button
              type="button"
              className={`${css.thumbnail} ${css.thumbnailFailed} ${css.thumbnailRefused}`}
              aria-label={refusal}
            >
              <img src={attachment.previewUrl} alt="" />
              <span className={css.failureGlyph} aria-hidden><IconWarningOutlineRegular size={16} /></span>
            </button>
          </Tooltip>
        )
        : upload?.status === 'error'
          ? (
            <Tooltip label={t('file.uploadFailed')} side="top" delayMs={300} portal>
              <button
                type="button"
                className={`${css.thumbnail} ${css.thumbnailFailed}`}
                aria-label={t('file.retry', { name })}
                onClick={() => { onRetry(attachment.id) }}
              >
                <img src={attachment.previewUrl} alt="" />
                <span className={css.failureGlyph} aria-hidden><IconRefreshOutlineRegular size={16} /></span>
              </button>
            </Tooltip>
          )
          : (
            <button
              type="button"
              className={css.thumbnail}
              title={t('image.openOriginal')}
              aria-busy={upload?.status === 'uploading'}
              onClick={() => { onOpenPreview(attachment) }}
            >
              <img src={attachment.previewUrl} alt={name} />
            </button>
          )}
      {upload?.status === 'uploading' && (
        <span className={css.progressTrack} aria-hidden>
          <span
            className={css.progressBar}
            style={upload.total === undefined || upload.total <= 0
              ? undefined
              : { width: `${String(Math.min(1, upload.loaded / upload.total) * 100)}%` }}
          />
        </span>
      )}
      <button
        type="button"
        className={css.remove}
        aria-label={t('image.remove', { name })}
        onClick={() => { onRemove(attachment.id) }}
      >
        <IconCloseFillRegular size={12} />
      </button>
    </div>
  )
}

/** Draft image previews, pending-file cards, drop target, and original-image preview. */
export function ComposerAttachments({
  attachments, canAcceptDrop, onAddFiles, onRemoveAttachment, uploads, onRetryFile, uploadFailureText, dropLimits, t, readFileDrag,
  useDocumentPortal,
}: ComposerAttachmentsInput & InjectFace<ComposerAttachmentsInjected>) {
  const Portal = useDocumentPortal()
  const [preview, setPreview] = useState<ComposerImageAttachment | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const dragDepth = useRef(0)
  const closePreview = useCallback(() => { setPreview(null) }, [])
  useEffect(() => {
    if (preview !== null && !attachments.some(attachment => attachment.id === preview.id)) setPreview(null)
  }, [attachments, preview])

  useEffect(() => {
    return installDocumentDropEvents(canAcceptDrop, onAddFiles, dragDepth, setDragActive, readFileDrag)
  }, [canAcceptDrop, onAddFiles, readFileDrag])

  const railItems = useMemo<ComposerRailItem[]>(() => attachments.map(attachment => ({
    id: attachment.id,
    attachment,
  })), [attachments])
  const renderRailItem = useCallback((item: ComposerRailItem) => {
    const attachment = item.attachment
    if (attachment.kind === 'terminal') {
      const name = t('file.terminalName')
      return (
        <DraftChip
          icon={<PluginArtworkTerminal size={14} />}
          label={`${name} · ${t('file.terminalRange', { lines: attachment.text.split('\n').length })}`}
          title={attachment.cwd}
          id={attachment.id}
          removeLabel={t('file.remove', { name })}
          onRemoveAttachment={onRemoveAttachment}
        />
      )
    }
    if (attachment.kind === 'reference') {
      const name = referenceName(attachment.path)
      const meta = referenceMeta(attachment.startLine, attachment.endLine)
      return (
        <DraftChip
          icon={<FileTypeIcon path={attachment.path} size={14} />}
          label={meta === undefined ? name : `${name} ${meta}`}
          title={attachment.path}
          id={attachment.id}
          removeLabel={t('file.remove', { name })}
          onRemoveAttachment={onRemoveAttachment}
        />
      )
    }
    return (
      <ComposerRailCard
        attachment={attachment}
        uploads={uploads}
        t={t}
        uploadFailureText={uploadFailureText}
        onRemove={onRemoveAttachment}
        onRetry={onRetryFile}
        onOpenPreview={setPreview}
      />
    )
  }, [onRemoveAttachment, onRetryFile, setPreview, t, uploadFailureText, uploads])

  return (
    <>
      {dragActive && (
        <DropOverlay
          Portal={Portal}
          disabled={!canAcceptDrop}
          labels={dropOverlayLabels(t, canAcceptDrop, dropLimits)}
        />
      )}
      {railItems.length > 0 && (
        <div className={css.rail}>
          <AttachmentRail
            items={railItems}
            labels={attachmentRailLabels(t)}
            renderItem={renderRailItem}
          />
        </div>
      )}
      {preview !== null && (
        <ImageLightbox
          src={preview.previewUrl}
          alt={preview.file.name || t('image.original')}
          labels={lightboxLabels(t)}
          onClose={closePreview}
        />
      )}
    </>
  )
}
