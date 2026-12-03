import { GripIcon } from '../../components/Icons.jsx';
import ReorderButtons from '../../components/ReorderButtons.jsx';
import { DropLine } from '../../useSortable.jsx';

/**
 * One reorderable part of a lesson card (video, text or documents). A rail on
 * the left carries everything about order: a grip to drag by, the position
 * students will see it in, and move up/down buttons for keyboard and touch.
 *
 * `sortable` is the object returned by useSortable for the card's sections.
 */
export default function LessonSection({
  sectionKey,
  label,
  index,
  count,
  sortable,
  busy,
  onMove,
  children,
}) {
  const edge = sortable.dropEdge(sectionKey);
  return (
    <div
      role="group"
      aria-label={`${label}, section ${index + 1} of ${count}`}
      {...sortable.itemProps(sectionKey)}
      className={`relative flex border-t border-line transition-opacity ${
        sortable.dragKey === sectionKey ? 'opacity-40' : ''
      } ${
        // A video preview would swallow the drop; let it fall through to us.
        sortable.dragging ? '[&_iframe]:pointer-events-none' : ''
      }`}
    >
      <DropLine edge={edge} />
      <div className="flex w-12 shrink-0 flex-col items-center gap-1.5 border-r border-line bg-surface-3/70 py-2.5">
        <div
          {...(busy ? {} : sortable.handleProps(sectionKey))}
          title={busy ? undefined : `Drag to move ${label}`}
          className={`grid h-8 w-8 place-items-center rounded-md text-muted transition-colors ${
            busy
              ? 'opacity-40'
              : 'cursor-grab hover:bg-surface hover:text-ink active:cursor-grabbing'
          }`}
        >
          <GripIcon className="h-5 w-5" />
        </div>
        <span
          aria-hidden="true"
          className="font-mono text-meta font-semibold text-ink-2"
        >
          {String(index + 1).padStart(2, '0')}
        </span>
        <ReorderButtons
          vertical
          id={sectionKey}
          title={label}
          index={index}
          count={count}
          disabled={busy}
          onMove={onMove}
        />
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
