import { describe, it, expect } from 'vitest';
import { moveItem, sectionOrder } from './lessonSections.js';

describe('sectionOrder', () => {
  it('shows video, text, then documents for a lesson nobody has reordered', () => {
    expect(sectionOrder({})).toEqual(['video', 'text', 'documents']);
    expect(sectionOrder({ section_order: null })).toEqual([
      'video',
      'text',
      'documents',
    ]);
  });

  it('uses the saved order', () => {
    expect(
      sectionOrder({ section_order: ['documents', 'video', 'text'] }),
    ).toEqual(['documents', 'video', 'text']);
  });

  it('always lists each section once, whatever was saved', () => {
    expect(
      sectionOrder({ section_order: ['text', 'nonsense', 'text'] }),
    ).toEqual(['text', 'video', 'documents']);
  });
});

describe('moveItem', () => {
  it('moves an item to a new place without changing the original list', () => {
    const list = ['a', 'b', 'c'];
    expect(moveItem(list, 'a', 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(list, 'c', 0)).toEqual(['c', 'a', 'b']);
    expect(list).toEqual(['a', 'b', 'c']);
  });

  it('returns the same list when nothing would move', () => {
    const list = ['a', 'b'];
    expect(moveItem(list, 'a', 0)).toBe(list);
    expect(moveItem(list, 'a', 2)).toBe(list);
    expect(moveItem(list, 'a', -1)).toBe(list);
    expect(moveItem(list, 'z', 0)).toBe(list);
  });
});
