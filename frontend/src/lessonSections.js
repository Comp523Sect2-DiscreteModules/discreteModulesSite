// A lesson shows up to three parts: its video, its Markdown text, and its
// documents (slides and PDFs). Admins choose the order; this is the order for
// a lesson nobody has rearranged, and what the student page used before
// ordering existed.
export const DEFAULT_SECTION_ORDER = ['video', 'text', 'documents'];

export const SECTION_LABELS = {
  video: 'Video',
  text: 'Lesson text',
  documents: 'Slides & documents',
};

// The saved order, made safe to render: unknown names are dropped and any
// section the saved list is missing goes at the end, so every section always
// appears exactly once.
export function sectionOrder(lesson) {
  const saved = Array.isArray(lesson?.section_order)
    ? lesson.section_order
    : [];
  const order = [];
  for (const key of [...saved, ...DEFAULT_SECTION_ORDER]) {
    if (DEFAULT_SECTION_ORDER.includes(key) && !order.includes(key)) {
      order.push(key);
    }
  }
  return order;
}

// A copy of `list` with `item` moved to `toIndex`.
export function moveItem(list, item, toIndex) {
  const from = list.indexOf(item);
  if (from === -1 || from === toIndex) return list;
  if (toIndex < 0 || toIndex >= list.length) return list;
  const next = [...list];
  next.splice(from, 1);
  next.splice(toIndex, 0, item);
  return next;
}
