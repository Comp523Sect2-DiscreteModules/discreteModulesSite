import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import {
  getModuleProgress,
  getScrollPosition,
  markCompleted,
  markStarted,
  recordReading,
  saveScrollPosition,
} from '../../progress.js';
import MathContent, { extractHeadings } from '../../components/MathContent.jsx';
import { ArrowLeftIcon } from '../../components/Icons.jsx';
import QuizLink from '../../components/QuizLink.jsx';
import { sectionOrder } from '../../lessonSections.js';
import { LessonDocuments } from '../../components/DocumentViewer.jsx';
import {
  EmptyState,
  ErrorState,
  ProgressBadge,
  PublishBadge,
  Skeleton,
} from '../../components/ui.jsx';

export default function LecturePage() {
  const { moduleId } = useParams();
  // Set by the editor's "View as student" link, so an admin who came from
  // editing this module gets a one-click way back.
  const location = useLocation();
  const editorPath = location.state?.editorPath;
  // A link straight to a heading (".../modules/2#l5-sets") wins over the saved
  // position. Read through a ref so clicking the outline doesn't re-run it.
  const hasHashRef = useRef(false);
  hasHashRef.current = Boolean(location.hash);
  const [module, setModule] = useState(null);
  const [error, setError] = useState(null);

  function load() {
    setError(null);
    setModule(null);
    api
      .getModule(moduleId)
      .then(setModule)
      .catch((err) => setError(err.message));
  }

  useEffect(load, [moduleId]);

  // Outline: each lesson, then its "##" / "###" headings.
  const outline = useMemo(() => {
    if (!module) return [];
    return module.lessons.map((lesson, i) => ({
      id: `lesson-${lesson.id}`,
      n: i + 1,
      title: lesson.title,
      headings: extractHeadings(lesson.content_md, `l${lesson.id}-`),
    }));
  }, [module]);

  const allIds = useMemo(
    () => outline.flatMap((l) => [l.id, ...l.headings.map((h) => h.id)]),
    [outline],
  );
  const articleRef = useRef(null);
  const endRef = useRef(null);
  const [ready, setReady] = useState(false);
  const { progress, activeId, reached, select } = useReadingPosition(
    allIds,
    articleRef,
    endRef,
  );
  const sidebarRef = useRef(null);
  useFollowActive(sidebarRef, activeId, allIds[0]);
  const [status, setStatus] = useState(
    () => getModuleProgress(moduleId).status,
  );

  // Don't measure reading until math, fonts and layout have settled: before
  // that the page is shorter than it will end up, so "the bottom" is wrong.
  useEffect(() => {
    if (!module) return;
    let cancelled = false;
    setReady(false);
    waitForLayout().then(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [module]);

  useRememberScroll(module?.id, ready, hasHashRef);

  // Opening a module starts it.
  useEffect(() => {
    if (!module) return;
    markStarted(module.id);
    setStatus(getModuleProgress(module.id).status);
  }, [module]);

  // Save how far through the lesson text the student has scrolled.
  useEffect(() => {
    if (!module || !ready) return;
    recordReading(module.id, progress);
    setStatus(getModuleProgress(module.id).status);
  }, [module, ready, progress]);

  // Completed once the end of the last lesson has stayed in view. If the
  // student has scrolled, a brief pause is enough (it rules out a layout
  // shift flashing past the end). If the whole module fit on screen with no
  // scrolling, wait a few seconds so it isn't completed by merely opening it.
  useEffect(() => {
    if (!module || !ready || !reached || module.lessons.length === 0) return;
    const t = setTimeout(
      () => {
        markCompleted(module.id);
        setStatus(getModuleProgress(module.id).status);
      },
      window.scrollY > 0 ? 500 : 4000,
    );
    return () => clearTimeout(t);
  }, [module, ready, reached]);

  if (error) {
    return (
      <div className="mx-auto max-w-reading px-4 py-10 sm:px-6">
        <ErrorState
          title="Couldn't load this module"
          message={error}
          onRetry={load}
        />
        <Link
          to="/"
          className="link mt-6 inline-flex items-center gap-1.5 text-sm"
        >
          <ArrowLeftIcon /> All modules
        </Link>
      </div>
    );
  }
  if (!module) return <LectureSkeleton />;

  const hasVideo = module.lessons.some((l) => l.video_url);
  const hasDocuments = module.lessons.some((l) => l.attachments?.length);

  return (
    <>
      <div
        role="progressbar"
        aria-label="Reading progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        className="fixed inset-x-0 top-15 z-20 h-[3px] bg-surface-3"
      >
        <div
          className="h-full bg-primary transition-[width] duration-100 ease-linear"
          style={{ width: `${progress * 100}%` }}
        />
      </div>

      <div className="bg-surface">
        {editorPath && (
          <div className="border-b border-primary-line bg-primary-soft">
            <div className="mx-auto flex max-w-shell flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6 lg:px-8">
              <span className="text-sm text-primary-ink">
                You're previewing this module as a student.
              </span>
              <Link to={editorPath} className="btn btn-sm btn-secondary">
                <ArrowLeftIcon /> Back to editing
              </Link>
            </div>
          </div>
        )}
        <div className="mx-auto flex max-w-shell items-start justify-center gap-10 px-4 sm:px-6 lg:gap-16 lg:px-8">
          {/* Capped to the space under the navbar so a long outline scrolls on
              its own, without moving the lesson. The -mx-1/px-1 pair leaves
              room for focus rings, which the scroll box would otherwise clip. */}
          <aside
            ref={sidebarRef}
            className="sticky top-[63px] -mx-1 hidden max-h-[calc(100dvh-63px)] w-[244px] shrink-0 flex-col gap-6 overflow-y-auto overscroll-contain px-1 py-10 motion-safe:scroll-smooth lg:flex [&>*]:shrink-0"
          >
            <Link
              to="/"
              className="link inline-flex items-center gap-1.5 self-start text-sm"
            >
              <ArrowLeftIcon /> All modules
            </Link>
            <div className="flex flex-col gap-0.5">
              <span className="eyebrow text-muted">Module</span>
              <span className="font-serif text-lg font-semibold leading-[26px]">
                {module.title}
              </span>
            </div>
            {outline.length > 0 && (
              <nav aria-label="Lesson outline" className="flex flex-col gap-2">
                <span className="eyebrow text-muted">In this module</span>
                <Outline
                  outline={outline}
                  activeId={activeId}
                  onSelect={select}
                />
              </nav>
            )}
            {module.quiz_form_url && (
              <QuizLink
                moduleId={module.id}
                url={module.quiz_form_url}
                className="btn btn-secondary justify-between rounded-lg"
                iconClassName="h-4 w-4 text-primary"
              >
                Practice quiz
              </QuizLink>
            )}
          </aside>

          <article
            ref={articleRef}
            className="min-w-0 max-w-reading flex-1 pb-24 pt-6 sm:pt-12"
          >
            <Link
              to="/"
              className="link mb-4 inline-flex items-center gap-1.5 text-sm lg:hidden"
            >
              <ArrowLeftIcon /> All modules
            </Link>

            {!module.published && (
              <div
                role="note"
                className="mb-6 flex items-start gap-2.5 rounded-lg border border-warning/60 bg-warning-soft px-4 py-3 text-sm text-warning-ink"
              >
                <PublishBadge published={false} />
                <span>
                  This module is a draft. Students can't see it until you
                  publish it.
                </span>
              </div>
            )}

            <header className="mb-8 flex flex-col gap-3 border-b border-line pb-7">
              <span className="eyebrow text-primary-ink">Module</span>
              <h1 className="font-serif text-[32px] font-semibold leading-[1.15] tracking-[-0.015em] sm:text-[42px]">
                {module.title}
              </h1>
              {module.description && (
                <p className="text-[17px] leading-[1.55] text-muted sm:text-[19px]">
                  {module.description}
                </p>
              )}
              <div className="mt-1 flex flex-wrap gap-2">
                <ProgressBadge status={status} />
                <Chip>
                  {module.lessons.length}{' '}
                  {module.lessons.length === 1 ? 'lesson' : 'lessons'}
                </Chip>
                {hasVideo && <Chip>Video</Chip>}
                {hasDocuments && <Chip>Slides &amp; documents</Chip>}
                {module.quiz_form_url && <Chip>Practice quiz</Chip>}
              </div>
            </header>

            {outline.length > 0 && (
              <details className="mb-7 rounded-lg border border-line-strong bg-surface-2 lg:hidden">
                <summary className="cursor-pointer px-4 py-3 text-[15px] font-semibold">
                  On this page
                </summary>
                <div className="px-2 pb-3">
                  <Outline
                    outline={outline}
                    activeId={activeId}
                    onSelect={select}
                  />
                </div>
              </details>
            )}

            {module.lessons.length === 0 && (
              <EmptyState title="No lessons yet">
                This module doesn't have any lessons yet.
              </EmptyState>
            )}

            {module.lessons.map((lesson, i) => (
              <section
                key={lesson.id}
                aria-labelledby={`lesson-${lesson.id}`}
                className="mb-12 border-b border-line pb-12 last:mb-0 last:border-0 last:pb-0"
              >
                <span className="eyebrow text-muted">Lesson {i + 1}</span>
                <h2
                  id={`lesson-${lesson.id}`}
                  className="mb-6 mt-1.5 font-serif text-[25px] font-semibold leading-[1.25] tracking-[-0.01em] sm:text-[29px]"
                >
                  {lesson.title}
                </h2>

                {/* The video, text and documents appear in the order the admin
                    chose in the editor. */}
                <div className="flex flex-col gap-8">
                  {sectionOrder(lesson).map((part) => {
                    if (part === 'video') {
                      return (
                        lesson.video_url && (
                          <div
                            key={part}
                            className="aspect-video overflow-hidden rounded-lg border border-line bg-surface-3"
                          >
                            <iframe
                              src={lesson.video_url}
                              title={lesson.title}
                              className="h-full w-full"
                              allowFullScreen
                            />
                          </div>
                        )
                      );
                    }
                    if (part === 'text') {
                      return (
                        lesson.content_md?.trim() && (
                          <MathContent
                            key={part}
                            markdown={lesson.content_md}
                            idPrefix={`l${lesson.id}-`}
                          />
                        )
                      );
                    }
                    return (
                      <LessonDocuments
                        key={part}
                        attachments={lesson.attachments}
                      />
                    );
                  })}
                </div>
              </section>
            ))}

            {/* Marks where the lesson text ends; reaching it is what
                completes the module (the quiz card below doesn't count). */}
            <div ref={endRef} aria-hidden="true" />

            {module.quiz_form_url && (
              <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-4 rounded-xl border border-primary-line bg-primary-soft p-5 sm:p-7">
                <div className="flex min-w-[16rem] flex-1 flex-col gap-1">
                  <h3 className="font-serif text-[21px] font-semibold leading-7">
                    Check your understanding
                  </h3>
                  <p className="text-[15px] leading-[22px] text-ink-2">
                    Try the practice quiz for this module.
                  </p>
                </div>
                <QuizLink
                  moduleId={module.id}
                  url={module.quiz_form_url}
                  className="btn btn-primary"
                >
                  Start practice quiz
                </QuizLink>
              </div>
            )}
          </article>
        </div>
      </div>
    </>
  );
}

function Chip({ children }) {
  return (
    <span className="whitespace-nowrap rounded-full border border-line px-2.5 py-0.5 text-meta font-semibold text-ink-2">
      {children}
    </span>
  );
}

// The lesson being read is tinted, and the exact spot within it (the lesson
// title or one of its headings) also gets a solid bar down its left edge.
function Outline({ outline, activeId, onSelect }) {
  const marker =
    'bg-primary-soft-2 before:absolute before:inset-y-1 before:left-0 before:w-1 before:rounded-full before:bg-primary';
  return (
    <ol className="flex flex-col gap-2">
      {outline.map((l) => {
        const onTitle = activeId === l.id;
        const inLesson = onTitle || l.headings.some((h) => h.id === activeId);
        return (
          <li key={l.id} className="flex flex-col gap-1">
            <a
              href={`#${l.id}`}
              onClick={() => onSelect(l.id)}
              aria-current={onTitle ? 'location' : undefined}
              className={`relative flex items-start gap-2.5 rounded-md py-1.5 pl-2.5 pr-2 transition-colors ${
                onTitle
                  ? marker
                  : inLesson
                    ? 'bg-primary-soft'
                    : 'hover:bg-surface-3'
              }`}
            >
              <span
                className={`grid h-[22px] w-[22px] shrink-0 place-items-center rounded-[6px] text-xs font-semibold ${
                  inLesson
                    ? 'bg-primary text-primary-fg'
                    : 'border border-line-strong text-muted'
                }`}
              >
                {l.n}
              </span>
              <span
                className={`text-[15px] font-semibold leading-[21px] ${
                  inLesson ? 'text-primary-ink' : 'text-ink'
                }`}
              >
                {l.title}
              </span>
            </a>
            {l.headings.length > 0 && (
              <ol className="ml-[17px] flex flex-col gap-0.5 border-l border-line pl-2.5">
                {l.headings.map((h) => {
                  const on = activeId === h.id;
                  return (
                    <li key={h.id}>
                      <a
                        href={`#${h.id}`}
                        onClick={() => onSelect(h.id)}
                        aria-current={on ? 'location' : undefined}
                        className={`relative block rounded-md py-1.5 pr-2.5 text-sm leading-5 transition-colors ${
                          h.level === 2 ? 'pl-[22px]' : 'pl-2.5'
                        } ${
                          on
                            ? `${marker} font-semibold text-primary-ink`
                            : 'font-medium text-ink-2 hover:bg-surface-3 hover:text-ink'
                        }`}
                      >
                        {h.text}
                      </a>
                    </li>
                  );
                })}
              </ol>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// Scrolls the sidebar (never the page) so the highlighted entry stays in view
// as the reader moves through the lesson. It only acts when the highlight
// changes, so browsing the sidebar by hand isn't undone.
function useFollowActive(sidebarRef, activeId, firstId) {
  useEffect(() => {
    const box = sidebarRef.current;
    const item = box?.querySelector('[aria-current="location"]');
    if (!item) return;
    // Back at the start, show the top of the sidebar, module name and all.
    if (activeId === firstId) {
      box.scrollTop = 0;
      return;
    }
    const outer = box.getBoundingClientRect();
    const inner = item.getBoundingClientRect();
    const margin = 48;
    if (
      inner.top < outer.top + margin ||
      inner.bottom > outer.bottom - margin
    ) {
      box.scrollTop +=
        inner.top + inner.height / 2 - (outer.top + outer.height / 2);
    }
  }, [sidebarRef, activeId, firstId]);
}

// Resolves once MathJax has typeset the page and fonts are loaded (or after a
// timeout, so a blocked CDN can't leave the page waiting forever).
function waitForLayout() {
  const mathReady = new Promise((resolve) => {
    const started = Date.now();
    (function check() {
      const mj = window.MathJax;
      if (mj?.typesetPromise) {
        Promise.resolve(mj.startup?.promise)
          .then(() => mj.typesetPromise([document.body]))
          .catch(() => {})
          .then(resolve);
      } else if (Date.now() - started > 6000) {
        resolve();
      } else {
        setTimeout(check, 100);
      }
    })();
  });
  const fontsReady = document.fonts?.ready ?? Promise.resolve();
  return Promise.all([mathReady, fontsReady]).then(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}

// How far down the page the window is, 0 (top) to 1 (very bottom).
function pageFraction() {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
}

// Puts the reader back where they left off, and keeps that spot saved as they
// scroll. Applies to everyone who opens a module (students, admins, super
// admins), each with their own spot, since progress is stored per signed-in
// user.
//
// Waits for `ready` (math and fonts laid out) before jumping, because earlier
// the page is shorter than it will be and the fraction would land too high.
// Nothing is saved until after the jump, so the initial scroll-to-top of a
// fresh page can't overwrite the saved spot.
function useRememberScroll(moduleId, ready, hasHashRef) {
  useEffect(() => {
    if (moduleId == null || !ready) return;

    if (!hasHashRef.current) {
      const saved = getScrollPosition(moduleId);
      if (saved > 0) {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        window.scrollTo(0, saved * Math.max(0, max));
      }
    }

    let latest = null;
    let timer = null;
    function flush() {
      timer = null;
      if (latest == null) return;
      saveScrollPosition(moduleId, latest);
      latest = null;
    }
    function onScroll() {
      latest = pageFraction();
      if (timer == null) timer = setTimeout(flush, 200);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    // Closing the tab or switching away doesn't wait for the debounce.
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
      // Leaving the module (route change) saves the last real scroll position.
      if (timer != null) clearTimeout(timer);
      flush();
    };
  }, [moduleId, ready, hasHashRef]);
}

// The height on screen a heading has to scroll above to count as current.
// Normally just under the navbar. Over the last screenful it slides down to
// the bottom edge, because the final sections can never scroll up that far.
function readingLine() {
  const top = 140;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const band = window.innerHeight - top;
  if (max <= 0 || band <= 0) return top;
  const remaining = Math.max(0, max - window.scrollY);
  return top + band * Math.max(0, 1 - remaining / Math.min(band, max));
}

// Tracks how far through the lesson text the reader is (0-1), whether they've
// reached its end, and which outline target they're on. `select` records a
// click in the outline: that entry stays current while it's on screen, until
// the reader scrolls by hand.
//
// Progress is measured against the lesson text itself, not the whole page:
// 0 at the top, and 1 exactly when the bottom edge of the screen reaches the
// end marker. The quiz card and the padding under the text don't count, and
// layout growth after load is picked up by the ResizeObserver below.
function useReadingPosition(ids, articleRef, endRef) {
  const [state, setState] = useState({
    progress: 0,
    activeId: null,
    reached: false,
  });
  const selectedRef = useRef(null);
  const updateRef = useRef(() => {});
  const select = useCallback((id) => {
    selectedRef.current = id;
    // Clicking a section already in place doesn't scroll, so refresh here.
    updateRef.current();
  }, []);

  useEffect(() => {
    let frame = null;
    function update() {
      frame = null;
      const article = articleRef.current;
      const end = endRef.current;
      let progress = 0;
      let reached = false;
      if (article && end) {
        const bottom = end.getBoundingClientRect().bottom + window.scrollY;
        // The scroll position at which the end marker reaches the screen's
        // bottom edge; progress is how far along that distance we've scrolled.
        const endScroll = bottom - window.innerHeight;
        reached = window.scrollY + 2 >= endScroll;
        progress = reached
          ? 1
          : Math.min(1, Math.max(0, window.scrollY / Math.max(1, endScroll)));
      }
      let activeId = ids[0] ?? null;
      const line = readingLine();
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top < line) activeId = id;
      }
      const chosen = selectedRef.current;
      const rect =
        chosen && document.getElementById(chosen)?.getBoundingClientRect();
      if (rect && rect.top >= 0 && rect.top < window.innerHeight) {
        activeId = chosen;
      }
      setState((s) =>
        Math.abs(s.progress - progress) > 0.002 ||
        s.activeId !== activeId ||
        s.reached !== reached
          ? { progress, activeId, reached }
          : s,
      );
    }
    function onScroll() {
      if (frame == null) frame = requestAnimationFrame(update);
    }
    function release() {
      selectedRef.current = null;
    }
    const manual = ['wheel', 'touchstart', 'mousedown', 'keydown'];
    updateRef.current = onScroll;
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    manual.forEach((e) =>
      window.addEventListener(e, release, { passive: true }),
    );
    // Math typesetting, fonts and images change the text's height after load.
    const observer =
      articleRef.current && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(onScroll)
        : null;
    if (observer) observer.observe(articleRef.current);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      manual.forEach((e) => window.removeEventListener(e, release));
      updateRef.current = () => {};
      observer?.disconnect();
      if (frame != null) cancelAnimationFrame(frame);
    };
  }, [ids, articleRef, endRef]);

  return { ...state, select };
}

function LectureSkeleton() {
  return (
    <div role="status" aria-live="polite" className="bg-surface">
      <span className="sr-only">Loading module…</span>
      <div
        className="mx-auto flex max-w-reading flex-col gap-4 px-4 py-12 sm:px-6"
        aria-hidden="true"
      >
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="mt-8 aspect-video w-full rounded-lg" />
        <Skeleton className="mt-4 h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    </div>
  );
}
