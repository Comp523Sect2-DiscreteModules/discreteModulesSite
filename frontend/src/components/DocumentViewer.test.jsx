import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DocumentViewer, { LessonDocuments } from './DocumentViewer.jsx';
import { api } from '../api.js';

vi.mock('../api.js', () => ({
  api: { getAttachmentFile: vi.fn() },
}));

// pdf.js needs a real browser, so it is replaced with a three-page fake. What
// is under test is the viewer around it: loading, paging, and failure states.
const rendered = [];
const fakePdf = {
  numPages: 3,
  destroy: vi.fn(),
  getPage: vi.fn(async (n) => ({
    getViewport: ({ scale }) => ({ width: 160 * scale, height: 90 * scale }),
    render: () => {
      rendered.push(n);
      return { promise: Promise.resolve(), cancel: vi.fn() };
    },
  })),
};
const getDocument = vi.fn();
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: {},
  getDocument: (...args) => getDocument(...args),
}));
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({
  default: '/worker.js',
}));

const SLIDES = { id: 4, title: 'Week 1 deck', source_type: 'presentation' };
const PDF = { id: 5, title: 'Reading', source_type: 'pdf' };

beforeEach(() => {
  rendered.length = 0;
  fakePdf.destroy.mockClear();
  api.getAttachmentFile.mockReset();
  api.getAttachmentFile.mockResolvedValue(new ArrayBuffer(8));
  getDocument.mockReset();
  getDocument.mockReturnValue({ promise: Promise.resolve(fakePdf) });

  // jsdom has no canvas and no layout: give the stage a size to draw into.
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
    drawImage: vi.fn(),
  }));
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 800,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 450,
  });
});

describe('DocumentViewer', () => {
  it('loads the file for the attachment and shows slide 1 of the deck', async () => {
    render(<DocumentViewer attachment={SLIDES} />);

    expect(
      await screen.findByRole('group', { name: 'Week 1 deck, slide 1 of 3' }),
    ).toBeInTheDocument();
    expect(api.getAttachmentFile).toHaveBeenCalledWith(4);
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    expect(screen.getByText('Slides')).toBeInTheDocument();
    await waitFor(() => expect(rendered).toContain(1));
  });

  it('calls the pages of a PDF pages, not slides', async () => {
    render(<DocumentViewer attachment={PDF} />);

    expect(
      await screen.findByRole('group', { name: 'Reading, page 1 of 3' }),
    ).toBeInTheDocument();
    expect(screen.getByText('PDF')).toBeInTheDocument();
  });

  it('moves with the arrow buttons and stops at the ends', async () => {
    const user = userEvent.setup();
    render(<DocumentViewer attachment={SLIDES} />);
    await screen.findByText('1 / 3');

    expect(
      screen.getByRole('button', { name: 'Previous slide' }),
    ).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next slide' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Previous slide' }));
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
    await waitFor(() => expect(rendered).toContain(3));
  });

  it('pages with the keyboard once the viewer has focus', async () => {
    const user = userEvent.setup();
    render(<DocumentViewer attachment={SLIDES} />);
    const stage = await screen.findByRole('group', { name: /slide 1 of 3/ });

    stage.focus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    await user.keyboard('{Home}');
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    await user.keyboard('{End}');
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
  });

  it('links to the PDF for download', async () => {
    render(<DocumentViewer attachment={SLIDES} />);

    const link = await screen.findByRole('link', {
      name: 'Download Week 1 deck as PDF',
    });
    expect(link).toHaveAttribute('href', '/api/attachments/4/file');
  });

  it('shows the server message when the file cannot be fetched, and retries', async () => {
    const user = userEvent.setup();
    api.getAttachmentFile.mockRejectedValueOnce(
      Object.assign(new Error('Document not found.'), { status: 404 }),
    );
    render(<DocumentViewer attachment={SLIDES} />);

    expect(await screen.findByText('Document not found.')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Download it instead' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('1 / 3')).toBeInTheDocument();
  });

  it('shows a friendly message when the PDF itself is unreadable', async () => {
    getDocument.mockReturnValueOnce({
      promise: Promise.reject(new Error('Invalid PDF structure')),
    });
    render(<DocumentViewer attachment={PDF} />);

    expect(await screen.findByText(/couldn't be opened/i)).toBeInTheDocument();
  });

  it('releases the document when it goes away', async () => {
    const { unmount } = render(<DocumentViewer attachment={SLIDES} />);
    await screen.findByText('1 / 3');

    unmount();

    expect(fakePdf.destroy).toHaveBeenCalled();
  });
});

describe('LessonDocuments', () => {
  it('renders one viewer per document, and nothing when there are none', async () => {
    const { container, rerender } = render(
      <LessonDocuments attachments={[SLIDES, PDF]} />,
    );
    expect(await screen.findAllByRole('figure')).toHaveLength(2);

    rerender(<LessonDocuments attachments={[]} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<LessonDocuments />);
    expect(container).toBeEmptyDOMElement();
  });
});
