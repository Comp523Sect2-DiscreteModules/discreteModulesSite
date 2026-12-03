// Markdown helpers shared by the lesson renderer (MathContent.jsx) and the
// editor preview (ModuleEditor.jsx).

// An escaped dollar sign, or a $$…$$, $…$, \(…\) or \[…\] math span.
const MATH = /\\\$|\$\$.+?\$\$|\$(?:\\.|[^$\\])+\$|\\\(.+?\\\)|\\\[.+?\\\]/g;

// Stands in for a math span; a private-use character that lessons won't contain.
const MARK = '';
const PLACEHOLDER = new RegExp(`${MARK}(\\d+)${MARK}`, 'g');

// Swaps math out for placeholders so that LaTeX characters (| _ *) aren't read
// as Markdown. `restore` puts the math back, escaped for use in HTML.
export function maskMath(text) {
  const spans = [];
  const masked = text.replace(
    MATH,
    (span) => `${MARK}${spans.push(span) - 1}${MARK}`,
  );
  const restore = (out) =>
    out.replace(PLACEHOLDER, (_, i) =>
      spans[i]
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;'),
    );
  return { masked, restore };
}

// The cells of a "| a | b |" line (the outer pipes are optional), or null if the
// line has no pipe outside math. "\|" is a literal pipe.
function splitRow(line) {
  const { masked } = maskMath(line.trim());
  if (!/(?<!\\)\|/.test(masked)) return null;
  const spans = line.trim().match(MATH) ?? [];
  return masked
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) =>
      cell
        .trim()
        .replace(/\\\|/g, '|')
        .replace(PLACEHOLDER, (_, i) => spans[i]),
    );
}

// Parses the table starting at lines[start]: a header row, a "|---|:--:|" row,
// then any number of body rows. Returns null if there is no table there.
export function parseTable(lines, start) {
  const header = splitRow(lines[start] ?? '');
  const divider = splitRow(lines[start + 1] ?? '');
  if (!header || !divider || header.length !== divider.length) return null;
  if (!divider.every((cell) => /^:?-+:?$/.test(cell))) return null;

  const align = divider.map((cell) => {
    if (cell.endsWith(':')) return cell.startsWith(':') ? 'center' : 'right';
    return cell.startsWith(':') ? 'left' : null;
  });

  const rows = [];
  let end = start + 2;
  while (end < lines.length) {
    const row = splitRow(lines[end]);
    if (!row) break;
    // Short rows are padded and extra cells dropped, as GitHub does.
    rows.push(header.map((_, i) => row[i] ?? ''));
    end++;
  }

  return { header, align, rows, count: end - start };
}
