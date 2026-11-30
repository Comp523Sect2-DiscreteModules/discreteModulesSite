import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DocumentIcon,
  DownloadIcon,
  ExitFullscreenIcon,
  FullscreenIcon,
  SlidesIcon,
} from './Icons.jsx';
import { ErrorState, Skeleton } from './ui.jsx';

// pdf.js is large, so it is only downloaded when a lesson actually has a
// document on screen. The "legacy" build runs on older browsers too.
let pdfjsPromise = null;
function loadPdfJs() {
  pdfjsPromise ??= Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ])
    .then(([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    })
    .catch((err) => {
      pdfjsPromise = null; // let a retry try again
      throw err;
    });
  return pdfjsPromise;
}

// True once the element has come near the screen (and stays true). Browsers
// without IntersectionObserver just load straight away.
function useNearViewport(ref) {
  const [near, setNear] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );
  useEffect(() => {
    if (near || !ref.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [near, ref]);
  return near;
}

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

/**
 * Shows one lesson document (a PDF, or a PowerPoint the server converted to
 * PDF) one page or slide at a time, with next/previous, a scrubber, keyboard
 * and swipe navigation, fullscreen and download.
 *
 * `attachment` is the metadata row from the API: { id, title, source_type }.
 */
export default function DocumentViewer({ attachment }) {
  const { id, title, source_type: sourceType } = attachment;
  const isSlides = sourceType === 'presentation';
  const noun = isSlides ? 'slide' : 'page';

  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const near = useNearViewport(rootRef);

  const [pdf, setPdf] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  // Width/height/ratio of the first page: the stage keeps that shape so the
  // lesson doesn't jump around while pages change.
  const [aspect, setAspect] = useState(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [fullscreen, setFullscreen] = useState(false);
  const [renderError, setRenderError] = useState(false);

  // Download and open the document once it is near the screen.
  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    let doc = null;
    setLoadError(null);
    setPdf(null);
    setPageNumber(1);

    (async () => {
      try {
        const [pdfjs, data] = await Promise.all([
          loadPdfJs(),
          api.getAttachmentFile(id),
        ]);
        doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
        const first = await doc.getPage(1);
        if (cancelled) {
          doc.destroy();
          return;
        }
        const view = first.getViewport({ scale: 1 });
        setAspect(view.width / view.height);
        setPdf(doc);
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err?.status
              ? err.message
              : "This document couldn't be opened. Try downloading it instead.",
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      doc?.destroy();
    };
  }, [id, near, attempt]);

  // Keep track of how much room the stage has.
  useEffect(() => {
    const el = stageRef.current;
    if (!el || !pdf) return;
    const measure = () =>
      setStageSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [pdf, fullscreen]);

  // Draw the current page, fitted inside the stage. It is painted on a spare
  // canvas first and then copied over, so changing page never flashes blank.
  useEffect(() => {
    if (!pdf || !stageSize.width || !stageSize.height) return;
    let cancelled = false;
    let task = null;

    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        const base = page.getViewport({ scale: 1 });
        const fit = Math.min(
          stageSize.width / base.width,
          stageSize.height / base.height,
        );
        const ratio = clamp(window.devicePixelRatio || 1, 1, 2.5);
        const viewport = page.getViewport({ scale: fit * ratio });

        const spare = document.createElement('canvas');
        spare.width = Math.floor(viewport.width);
        spare.height = Math.floor(viewport.height);
        task = page.render({
          canvasContext: spare.getContext('2d'),
          viewport,
        });
        await task.promise;
        if (cancelled) return;

        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = spare.width;
        canvas.height = spare.height;
        canvas.style.width = `${spare.width / ratio}px`;
        canvas.style.height = `${spare.height / ratio}px`;
        canvas.getContext('2d').drawImage(spare, 0, 0);
        setRenderError(false);
      } catch (err) {
        // Cancelling a draw that was overtaken by a newer one is expected.
        if (!cancelled && err?.name !== 'RenderingCancelledException') {
          setRenderError(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, pageNumber, stageSize]);

  useEffect(() => {
    const onChange = () =>
      setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const total = pdf?.numPages ?? 0;
  const go = useCallback(
    (n) => setPageNumber((current) => clamp(n(current), 1, Math.max(1, total))),
    [total],
  );

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
    } else {
      rootRef.current?.requestFullscreen?.().catch(() => {});
    }
  }

  function handleKeyDown(e) {
    // Leave typing, sliders and buttons alone: only react to the viewer itself.
    if (e.target.tagName === 'INPUT') return;
    // Up/down and Page keys are left alone so they keep scrolling the lesson.
    const keys = {
      ArrowRight: () => go((n) => n + 1),
      ArrowLeft: () => go((n) => n - 1),
      Home: () => go(() => 1),
      End: () => go(() => total),
      f: toggleFullscreen,
    };
    const action = keys[e.key];
    if (action && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      action();
    }
  }

  // Swipe left/right on touch screens.
  const swipeStart = useRef(null);
  const onTouchStart = (e) => {
    swipeStart.current = e.touches[0].clientX;
  };
  const onTouchEnd = (e) => {
    if (swipeStart.current == null) return;
    const dx = e.changedTouches[0].clientX - swipeStart.current;
    swipeStart.current = null;
    if (Math.abs(dx) > 50) go((n) => (dx < 0 ? n + 1 : n - 1));
  };

  const fileUrl = `/api/attachments/${id}/file`;
  const Icon = isSlides ? SlidesIcon : DocumentIcon;

  return (
    <figure
      ref={rootRef}
      aria-label={`${isSlides ? 'Slides' : 'Document'}: ${title}`}
      onKeyDown={handleKeyDown}
      className={`group/viewer m-0 flex flex-col overflow-hidden border border-line bg-surface ${
        fullscreen ? 'h-screen rounded-none' : 'rounded-xl shadow-xs'
      }`}
    >
      <figcaption className="flex items-center gap-2.5 border-b border-line bg-surface-2 px-4 py-2.5">
        <Icon className="h-4 w-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate font-sans text-[15px] font-semibold text-ink">
          {title}
        </span>
        <span className="shrink-0 rounded-full border border-line px-2 py-0.5 font-sans text-xs font-semibold text-ink-2">
          {isSlides ? 'Slides' : 'PDF'}
        </span>
      </figcaption>

      {loadError ? (
        <div className="p-4">
          <ErrorState
            title="Couldn't show this document"
            message={loadError}
            onRetry={() => setAttempt((a) => a + 1)}
          />
          <a href={fileUrl} download className="link mt-3 inline-block text-sm">
            Download it instead
          </a>
        </div>
      ) : !pdf ? (
        <div
          role="status"
          aria-live="polite"
          className="aspect-video bg-surface-3 p-6"
        >
          <span className="sr-only">Loading {title}…</span>
          <Skeleton className="h-full w-full rounded-md" />
        </div>
      ) : (
        <>
          <div
            ref={stageRef}
            tabIndex={0}
            role="group"
            aria-roledescription="carousel"
            aria-label={`${title}, ${noun} ${pageNumber} of ${total}`}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
            style={fullscreen ? undefined : { aspectRatio: aspect }}
            className={`relative grid w-full place-items-center bg-surface-3 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-primary-soft-2 ${
              fullscreen ? 'min-h-0 flex-1' : 'max-h-[88vh]'
            }`}
          >
            <canvas
              ref={canvasRef}
              aria-hidden="true"
              className="max-h-full max-w-full bg-white shadow-md ring-1 ring-black/5"
            />
            {renderError && (
              <p
                role="alert"
                className="absolute inset-x-4 bottom-3 rounded-md bg-danger-soft px-3 py-2 text-center text-sm font-semibold text-danger-ink"
              >
                Couldn't draw this {noun}.
              </p>
            )}
            {total > 1 && (
              <>
                <EdgeButton
                  side="left"
                  label={`Previous ${noun}`}
                  disabled={pageNumber <= 1}
                  onClick={() => go((n) => n - 1)}
                />
                <EdgeButton
                  side="right"
                  label={`Next ${noun}`}
                  disabled={pageNumber >= total}
                  onClick={() => go((n) => n + 1)}
                />
              </>
            )}
          </div>

          <div className="flex items-center gap-3 border-t border-line bg-surface px-3 py-2 font-sans sm:px-4">
            <span
              aria-live="polite"
              className="min-w-[4.5rem] text-sm font-semibold tabular-nums text-ink-2"
            >
              {pageNumber} / {total}
            </span>
            {total > 1 ? (
              <input
                type="range"
                min={1}
                max={total}
                value={pageNumber}
                onChange={(e) => setPageNumber(Number(e.target.value))}
                aria-label={`Go to ${noun}`}
                className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[rgb(var(--c-primary))]"
              />
            ) : (
              <span className="flex-1" />
            )}
            <a
              href={fileUrl}
              download={`${title}.pdf`}
              title="Download PDF"
              aria-label={`Download ${title} as PDF`}
              className="grid h-9 w-9 place-items-center rounded-md text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink"
            >
              <DownloadIcon />
            </a>
            <button
              type="button"
              onClick={toggleFullscreen}
              title={fullscreen ? 'Exit full screen' : 'Full screen'}
              aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
              className="grid h-9 w-9 place-items-center rounded-md text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink"
            >
              {fullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
            </button>
          </div>
        </>
      )}
    </figure>
  );
}

// Big, quiet previous/next targets down each side of the page.
function EdgeButton({ side, label, disabled, onClick }) {
  const Chevron = side === 'left' ? ChevronLeftIcon : ChevronRightIcon;
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`absolute top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-line bg-surface/90 text-ink opacity-0 shadow-md backdrop-blur transition-opacity hover:bg-surface focus-visible:opacity-100 disabled:hidden group-hover/viewer:opacity-100 max-sm:opacity-100 ${
        side === 'left' ? 'left-3' : 'right-3'
      }`}
    >
      <Chevron className="h-5 w-5" />
    </button>
  );
}

/** A lesson's documents, one viewer each. Renders nothing if there are none. */
export function LessonDocuments({ attachments }) {
  if (!attachments?.length) return null;
  return (
    <div className="mt-8 flex flex-col gap-6">
      {attachments.map((a) => (
        <DocumentViewer key={a.id} attachment={a} />
      ))}
    </div>
  );
}
