import { useEffect, useRef } from 'react';
import { maskMath, parseTable } from '../markdown.js';

// Minimal Markdown-ish rendering: this base layer only needs to prove that
// LaTeX renders correctly (per spec 3.3), so it handles headings, bold,
// italic, bullet lists, tables and paragraphs with a light touch rather than
// pulling in a full Markdown library. Swap in `marked` or `react-markdown` once
// real lesson content from Prof. Lytle needs richer formatting.
//
// Styling lives in index.css under .prose-lesson. Lesson "## " renders as h3
// and "### " as h4 so they sit below the lesson title (h2) in the hierarchy.
// Headings get ids so the lecture outline can link to them.

export function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

// Slugs for one lesson's headings, in order. A repeated heading ("Examples")
// gets a number, so every outline entry points at its own spot.
function headingSlugger() {
  const used = new Set();
  return (text) => {
    const base = slugify(text);
    let slug = base;
    for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
    used.add(slug);
    return slug;
  };
}

// Returns [{ level: 1 | 2, text, id }] for "## " and "### " lines.
export function extractHeadings(md = '', idPrefix = '') {
  const slug = headingSlugger();
  return md
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('## ') || l.startsWith('### '))
    .map((l) => {
      const level = l.startsWith('### ') ? 2 : 1;
      const text = l.slice(level === 2 ? 4 : 3);
      return { level, text: stripInline(text), id: idPrefix + slug(text) };
    });
}

// Replaces bold and italic marks, leaving anything inside math alone.
function formatInline(text, bold, italic) {
  const { masked, restore } = maskMath(text);
  return restore(
    masked
      .replace(/\*\*(.+?)\*\*/g, bold)
      .replace(/\*(?![\s*])([^*]*[^\s*])\*/g, italic)
      .replace(/_(.+?)_/g, italic),
  );
}

function stripInline(text) {
  // restore() escapes math for HTML; headings are shown as plain text.
  return formatInline(text, '$1', '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function renderMarkdownish(md, idPrefix) {
  const lines = md.split('\n');
  const html = [];
  const slug = headingSlugger();
  let inList = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const table = parseTable(lines, i);

    if (table) {
      closeList();
      html.push(renderTable(table));
      i += table.count - 1;
    } else if (line.startsWith('### ')) {
      closeList();
      const text = line.slice(4);
      html.push(`<h4 id="${idPrefix}${slug(text)}">${inline(text)}</h4>`);
    } else if (line.startsWith('## ')) {
      closeList();
      const text = line.slice(3);
      html.push(`<h3 id="${idPrefix}${slug(text)}">${inline(text)}</h3>`);
    } else if (line.startsWith('- ')) {
      if (!inList) {
        html.push('<ul>');
        inList = true;
      }
      html.push(`<li>${inline(line.slice(2))}</li>`);
    } else if (line === '') {
      closeList();
    } else {
      closeList();
      html.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();

  function closeList() {
    if (inList) {
      html.push('</ul>');
      inList = false;
    }
  }

  function inline(text) {
    return formatInline(text, '<strong>$1</strong>', '<em>$1</em>');
  }

  function renderTable({ header, align, rows }) {
    const cells = (tag, row) =>
      row
        .map((cell, i) => {
          const style = align[i] ? ` style="text-align:${align[i]}"` : '';
          return `<${tag}${style}>${inline(cell)}</${tag}>`;
        })
        .join('');
    const body = rows.map((row) => `<tr>${cells('td', row)}</tr>`).join('');
    // The wrapper lets a wide table scroll sideways on narrow screens.
    return `<div class="table-wrap"><table><thead><tr>${cells('th', header)}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  return html.join('\n');
}

export default function MathContent({
  markdown,
  idPrefix = '',
  size = 'base',
}) {
  const ref = useRef(null);

  useEffect(() => {
    if (window.MathJax?.typesetPromise) {
      window.MathJax.typesetPromise([ref.current]).catch((err) =>
        console.error('MathJax typeset error:', err),
      );
    }
  }, [markdown]);

  return (
    <div
      ref={ref}
      className={`prose-lesson ${size === 'sm' ? 'prose-lesson-sm' : ''}`}
      dangerouslySetInnerHTML={{
        __html: renderMarkdownish(markdown ?? '', idPrefix),
      }}
    />
  );
}
