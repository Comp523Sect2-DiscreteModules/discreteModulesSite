import { ChevronDownIcon, ChevronUpIcon } from './Icons.jsx';

// Move-up / move-down buttons: the keyboard and touch alternative to dragging.
// `onMove(id, newIndex)` is called with the item's neighbouring position.
export default function ReorderButtons({
  id,
  title,
  index,
  count,
  disabled,
  onMove,
  vertical = false,
}) {
  const btn =
    'grid h-7 w-7 place-items-center rounded-md border border-line-strong bg-surface text-ink-2 transition-colors hover:border-primary hover:bg-primary-soft hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-line-strong disabled:hover:bg-surface';
  return (
    <div className={`flex items-center gap-1 ${vertical ? 'flex-col' : ''}`}>
      <button
        type="button"
        aria-label={`Move ${title} up`}
        title="Move up"
        disabled={disabled || index <= 0}
        onClick={() => onMove(id, index - 1)}
        className={btn}
      >
        <ChevronUpIcon />
      </button>
      <button
        type="button"
        aria-label={`Move ${title} down`}
        title="Move down"
        disabled={disabled || index >= count - 1}
        onClick={() => onMove(id, index + 1)}
        className={btn}
      >
        <ChevronDownIcon />
      </button>
    </div>
  );
}
