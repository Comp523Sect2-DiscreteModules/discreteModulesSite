import { useState } from 'react';

// Our own drag type. Dropping something with only this type on a text box does
// nothing, whereas dragging plain text would paste it into the box.
const DRAG_TYPE = 'application/x-dmra-sortable';

/**
 * Drag-and-drop reordering for a list, using the browser's native drag events
 * (the same approach as the module list on the admin dashboard).
 *
 * `keys` is the list's current order and `onMove(key, toIndex)` is called when
 * something is dropped. Spread `handleProps(key)` on the small grip that is
 * dragged (the item's whole box is shown as the drag image) and `itemProps(key)`
 * on the box that can be dropped onto. `dropEdge(key)` says which edge of the
 * box to draw the "it will land here" line on.
 */
export function useSortable(keys, onMove) {
  const [dragKey, setDragKey] = useState(null);
  const [overKey, setOverKey] = useState(null);

  function end() {
    setDragKey(null);
    setOverKey(null);
  }

  return {
    dragKey,
    dragging: dragKey !== null,

    handleProps: (key) => ({
      draggable: true,
      onDragStart(e) {
        const box = e.currentTarget.closest('[data-sortable-item]');
        if (box) e.dataTransfer.setDragImage(box, 24, 24);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData(DRAG_TYPE, String(key));
        setDragKey(key);
      },
      onDragEnd: end,
    }),

    itemProps: (key) => ({
      'data-sortable-item': '',
      onDragOver(e) {
        if (dragKey === null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (overKey !== key) setOverKey(key);
      },
      onDrop(e) {
        if (dragKey === null) return;
        e.preventDefault();
        onMove(dragKey, keys.indexOf(key));
        end();
      },
    }),

    // 'before' or 'after' on the box the dragged item is over, else null. The
    // item lands in that box's place, so it goes before when it comes from below.
    dropEdge(key) {
      if (dragKey === null || overKey !== key || dragKey === key) return null;
      return keys.indexOf(dragKey) > keys.indexOf(key) ? 'before' : 'after';
    },
  };
}

// The line showing where a dragged item will land. Sits inside the box it is
// drawn on, which must be `relative`.
export function DropLine({ edge }) {
  if (!edge) return null;
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute inset-x-0 z-10 h-[3px] rounded-full bg-primary ${
        edge === 'before' ? 'top-0' : 'bottom-0'
      }`}
    />
  );
}
