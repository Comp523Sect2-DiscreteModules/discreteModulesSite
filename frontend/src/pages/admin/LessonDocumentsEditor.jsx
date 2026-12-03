import { useRef, useState } from 'react';
import { api } from '../../api.js';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import DocumentViewer from '../../components/DocumentViewer.jsx';
import {
  DocumentIcon,
  GripIcon,
  SlidesIcon,
  TrashIcon,
  UploadIcon,
} from '../../components/Icons.jsx';
import ReorderButtons from '../../components/ReorderButtons.jsx';
import { moveItem } from '../../lessonSections.js';
import { DropLine, useSortable } from '../../useSortable.jsx';

const ACCEPT = '.pdf,.pptx,.ppsx,.ppt';
const ACCEPTED = /\.(pdf|pptx|ppsx|ppt)$/i;

function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * The "Documents" strip on a lesson card in the editor: upload PDFs and
 * PowerPoints (by button or drag and drop), rename, preview exactly what
 * students will see, put them in order and remove them. Everything saves
 * immediately; there is no separate Save step.
 */
export default function LessonDocumentsEditor({ lesson, onChanged }) {
  const saved = lesson.attachments ?? [];
  // While a new order is being saved it is shown right away.
  const [pendingIds, setPendingIds] = useState(null);
  const attachments = pendingIds
    ? pendingIds.map((id) => saved.find((a) => a.id === id)).filter(Boolean)
    : saved;
  const ids = attachments.map((a) => a.id);
  const sortable = useSortable(ids, moveDocument);
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(null); // the file being uploaded
  const [error, setError] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [previewing, setPreviewing] = useState(null); // an attachment id
  const [removing, setRemoving] = useState(null); // an attachment

  async function uploadAll(fileList) {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setError(null);

    const rejected = files.filter((f) => !ACCEPTED.test(f.name));
    if (rejected.length > 0) {
      setError(
        `${rejected.map((f) => f.name).join(', ')}: only PDF and PowerPoint (.pptx, .ppsx, .ppt) files can be added.`,
      );
    }

    for (const file of files.filter((f) => ACCEPTED.test(f.name))) {
      setBusy(file);
      try {
        await api.uploadAttachment(lesson.id, file);
        onChanged();
      } catch (err) {
        setError(`${file.name}: ${err.message}`);
        break;
      }
    }
    setBusy(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  async function moveDocument(id, toIndex) {
    const next = moveItem(ids, id, toIndex);
    if (pendingIds || next === ids) return;
    setError(null);
    setPendingIds(next);
    try {
      await api.reorderAttachments(lesson.id, next);
      await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setPendingIds(null);
    }
  }

  async function rename(attachment, title) {
    const next = title.trim();
    if (!next || next === attachment.title) return;
    setError(null);
    try {
      await api.renameAttachment(attachment.id, next);
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  const converting = busy && !/\.pdf$/i.test(busy.name);

  return (
    <div
      className="flex flex-col gap-3 bg-surface-2/60 px-[18px] py-3.5"
      onDragOver={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        // Reordering drags also end here; only dropped files are uploads.
        if (!busy && e.dataTransfer?.files?.length)
          uploadAll(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-2">
          <h4 className="text-sm font-semibold">Slides &amp; documents</h4>
          {attachments.length > 0 && (
            <span className="rounded-full bg-surface-3 px-2 text-meta font-semibold leading-[22px] text-ink-2">
              {attachments.length}
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => inputRef.current?.click()}
          className="btn btn-sm btn-secondary h-[34px]"
        >
          <UploadIcon /> Add PDF or PowerPoint
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          aria-label={`Add documents to ${lesson.title}`}
          onChange={(e) => uploadAll(e.target.files)}
        />
      </div>

      <p className="text-meta text-muted">
        <strong className="font-semibold text-ink-2">
          PDFs are preferred.
        </strong>{' '}
        PowerPoints work too, but they are usually much larger and are converted
        to PDF on upload, which is slower and more likely to fail.
      </p>

      {attachments.length === 0 && !busy && (
        <p
          className={`rounded-lg border-[1.5px] border-dashed px-4 py-5 text-center text-sm transition-colors ${
            dragging
              ? 'border-primary bg-primary-soft text-primary-ink'
              : 'border-line-strong text-muted'
          }`}
        >
          Drop a PDF or PowerPoint here, or use the button. Students see it as a
          slide viewer under the lesson text.
        </p>
      )}

      {dragging && attachments.length > 0 && (
        <p className="rounded-lg border-[1.5px] border-dashed border-primary bg-primary-soft px-4 py-3 text-center text-sm font-semibold text-primary-ink">
          Drop to add to this lesson
        </p>
      )}

      {attachments.length > 0 && (
        <ul
          className={`flex flex-col gap-2 ${
            sortable.dragging ? '[&_iframe]:pointer-events-none' : ''
          }`}
        >
          {attachments.map((a, i) => {
            const Icon =
              a.source_type === 'presentation' ? SlidesIcon : DocumentIcon;
            const open = previewing === a.id;
            return (
              <li
                key={a.id}
                {...sortable.itemProps(a.id)}
                className={`relative flex flex-col gap-2 transition-opacity ${
                  sortable.dragKey === a.id ? 'opacity-40' : ''
                }`}
              >
                <DropLine edge={sortable.dropEdge(a.id)} />
                <div className="flex items-center gap-2.5 rounded-lg border border-line bg-surface px-3 py-2">
                  {attachments.length > 1 && (
                    <div
                      {...(pendingIds ? {} : sortable.handleProps(a.id))}
                      title={`Drag to move ${a.title}`}
                      className="-ml-1 grid h-7 w-6 shrink-0 cursor-grab place-items-center rounded text-muted hover:bg-surface-3 hover:text-ink active:cursor-grabbing"
                    >
                      <GripIcon className="h-4 w-4" />
                    </div>
                  )}
                  <Icon className="h-4 w-4 shrink-0 text-primary" />
                  <input
                    defaultValue={a.title}
                    aria-label={`Title of ${a.title}`}
                    maxLength={200}
                    onBlur={(e) => {
                      rename(a, e.target.value);
                      // An emptied box snaps back to the saved title.
                      if (!e.target.value.trim()) e.target.value = a.title;
                    }}
                    onKeyDown={(e) =>
                      e.key === 'Enter' && e.currentTarget.blur()
                    }
                    className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 py-1 text-[15px] font-semibold text-ink hover:border-line-strong focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary-soft-2"
                  />
                  <span className="hidden whitespace-nowrap text-meta text-muted sm:inline">
                    {a.source_type === 'presentation' ? 'Slides' : 'PDF'} ·{' '}
                    {formatSize(a.size_bytes)}
                  </span>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setPreviewing(open ? null : a.id)}
                    className="btn btn-sm btn-ghost h-[32px]"
                  >
                    {open ? 'Hide preview' : 'Preview'}
                  </button>
                  {attachments.length > 1 && (
                    <ReorderButtons
                      id={a.id}
                      title={a.title}
                      index={i}
                      count={attachments.length}
                      disabled={Boolean(pendingIds)}
                      onMove={moveDocument}
                    />
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${a.title}`}
                    title="Remove"
                    onClick={() => setRemoving(a)}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-danger-ink transition-colors hover:bg-danger-soft"
                  >
                    <TrashIcon className="h-4 w-4" />
                  </button>
                </div>
                {open && <DocumentViewer attachment={a} />}
              </li>
            );
          })}
        </ul>
      )}

      <div role="status" aria-live="polite" className="text-sm">
        {busy && (
          <p className="flex items-center gap-2 font-medium text-ink-2">
            <span
              className="h-3.5 w-3.5 rounded-full border-2 border-primary border-t-transparent motion-safe:animate-spin"
              aria-hidden="true"
            />
            {converting
              ? `Converting ${busy.name} to slides… this can take up to a minute.`
              : `Uploading ${busy.name}…`}
          </p>
        )}
        {error && <p className="font-semibold text-danger-ink">{error}</p>}
      </div>

      {removing && (
        <ConfirmDialog
          title={`Remove "${removing.title}"?`}
          confirmLabel="Remove"
          onConfirm={async () => {
            await api.deleteAttachment(removing.id);
            if (previewing === removing.id) setPreviewing(null);
            onChanged();
          }}
          onClose={() => setRemoving(null)}
        >
          <p>
            This removes the document from the lesson. Students will no longer
            see it. This can't be undone.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
