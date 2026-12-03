import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { api } from '../../api.js';
import LecturePage from './LecturePage.jsx';

vi.mock('../../api.js', () => ({ api: { getModule: vi.fn() } }));
vi.mock('../../components/MathContent.jsx', () => ({
  default: ({ markdown }) => <p>{markdown}</p>,
  extractHeadings: () => [],
}));
vi.mock('../../components/DocumentViewer.jsx', () => ({
  LessonDocuments: ({ attachments }) =>
    attachments?.length ? <p>Documents</p> : null,
}));

const lesson = (extra) => ({
  id: 3,
  title: 'Sets',
  content_md: 'The lesson text',
  video_url: 'https://www.youtube.com/embed/abc',
  attachments: [{ id: 1, title: 'Deck', source_type: 'pdf' }],
  ...extra,
});

async function renderOrder(extra) {
  api.getModule.mockResolvedValue({
    id: 2,
    title: 'Set Theory',
    published: true,
    quiz_form_url: null,
    lessons: [lesson(extra)],
  });
  const { container } = render(
    <MemoryRouter initialEntries={['/modules/2']}>
      <Routes>
        <Route path="/modules/:moduleId" element={<LecturePage />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByText('The lesson text');
  // Everything in the lesson, in page order.
  return [...container.querySelectorAll('iframe, p')]
    .map((el) => (el.tagName === 'IFRAME' ? 'video' : el.textContent))
    .filter((t) => ['video', 'The lesson text', 'Documents'].includes(t));
}

beforeEach(() => {
  window.MathJax = { typesetPromise: () => Promise.resolve() };
  api.getModule.mockReset();
});

describe('LecturePage section order', () => {
  it('shows video, text, then documents when the lesson was never reordered', async () => {
    expect(await renderOrder()).toEqual([
      'video',
      'The lesson text',
      'Documents',
    ]);
  });

  it('follows the order the admin chose', async () => {
    expect(
      await renderOrder({ section_order: ['documents', 'text', 'video'] }),
    ).toEqual(['Documents', 'The lesson text', 'video']);
  });
});
