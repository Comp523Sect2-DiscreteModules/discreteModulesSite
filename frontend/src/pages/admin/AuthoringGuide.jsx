// Collapsible quick reference on the admin dashboard: the Markdown the lesson
// renderer understands (see MathContent.jsx, which is deliberately small), plus
// how videos and documents work. Keep the Markdown list in step with that file.

const MARKDOWN_ROWS = [
  { you: '## Heading', get: 'A section heading' },
  { you: '### Subheading', get: 'A smaller heading under it' },
  { you: '**bold text**', get: 'Bold text' },
  { you: '_italic text_ or *italic text*', get: 'Italic text' },
  { you: '- an item', get: 'A bulleted list (one "- " per line)' },
  {
    you: '| p | q |\n|---|---|\n| T | F |',
    get: 'A table: a header row, a row of dashes, then one row per line',
  },
  { you: '$x^2 + 1$', get: 'Inline math, inside a sentence' },
  {
    you: '$$\\int_0^1 x\\,dx$$',
    get: 'Display math, centered on its own line',
  },
];

export default function AuthoringGuide() {
  return (
    <details className="card group mt-8 rounded-[14px]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-[14px] px-5 py-4 text-base font-semibold [&::-webkit-details-marker]:hidden">
        <span>Lesson writing guide</span>
        <span className="text-sm font-normal text-muted group-open:hidden">
          Markdown basics, videos and documents · Show
        </span>
        <span className="hidden text-sm font-normal text-muted group-open:inline">
          Hide
        </span>
      </summary>

      <div className="flex flex-col gap-6 border-t border-line px-5 pb-5 pt-4 text-sm text-ink-2">
        <section aria-labelledby="guide-md">
          <h2 id="guide-md" className="mb-1 text-base font-semibold text-ink">
            Markdown basics
          </h2>
          <p className="mb-3">
            Lesson text is written in Markdown: plain text with a few marks that
            turn into formatting. The toolbar above the editor inserts these for
            you, and everything below works in the lesson editor.
          </p>
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-left">
              <thead className="bg-surface-2 text-xs uppercase tracking-[0.06em] text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    You type
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Students see
                  </th>
                </tr>
              </thead>
              <tbody>
                {MARKDOWN_ROWS.map((r) => (
                  <tr key={r.you} className="border-t border-line">
                    <td className="whitespace-pre-line px-3 py-2 font-mono text-[13px] text-ink">
                      {r.you}
                    </td>
                    <td className="px-3 py-2">{r.get}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            <li>
              Every line is its own paragraph, so press Enter once between
              paragraphs. Blank lines are fine but not needed.
            </li>
            <li>
              Put a space after <code className="font-mono">##</code>,{' '}
              <code className="font-mono">###</code> and{' '}
              <code className="font-mono">-</code>, or they show up as plain
              text.
            </li>
            <li>
              Links, images and numbered lists aren't supported. Use the video
              and document options for richer material.
            </li>
          </ul>
        </section>

        <section aria-labelledby="guide-video">
          <h2
            id="guide-video"
            className="mb-1 text-base font-semibold text-ink"
          >
            Videos
          </h2>
          <p>
            Each lesson can show one YouTube video above its text. In the lesson
            editor, paste the video's link (or YouTube's Share → Embed code)
            into the <strong className="font-semibold">Video</strong> box and
            click Save video. Use Replace video to swap it or Remove video to
            take it off.
          </p>
        </section>

        <section aria-labelledby="guide-docs">
          <h2 id="guide-docs" className="mb-1 text-base font-semibold text-ink">
            PDFs and PowerPoints
          </h2>
          <p>
            <strong className="font-semibold text-ink">
              PDFs are preferred.
            </strong>{' '}
            PowerPoint files (.pptx, .ppsx, .ppt) are supported, but they are
            usually much larger and have to be converted to PDF on upload, so
            they are slower and more likely to fail. If a PowerPoint upload
            errors, export it to PDF from PowerPoint and upload that instead.
          </p>
        </section>
      </div>
    </details>
  );
}
