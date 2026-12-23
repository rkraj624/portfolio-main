const TABLE_SEPARATOR_RE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/;
const SINGLE_COL_SEPARATOR_RE = /^\s*\|\s*:?-{2,}:?\s*\|\s*$/;
const HORIZONTAL_RULE_RE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;

const HTML_TAG_NAMES = [
  'a', 'abbr', 'article', 'aside', 'b', 'blockquote', 'br', 'caption', 'code',
  'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure',
  'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i', 'img',
  'ins', 'kbd', 'li', 'main', 'mark', 'nav', 'ol', 'p', 'pre', 'q', 's',
  'section', 'small', 'span', 'strong', 'sub', 'summary', 'sup', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
].join('|');

const KNOWN_HTML_BLOCK_BREAK_RE = new RegExp(
  `<(?:br\\s*/?|/(?:p|div|li|tr|h[1-6]|blockquote|section|article))>`,
  'gi'
);
const KNOWN_HTML_TAG_RE = new RegExp(
  `<\\/?(?:${HTML_TAG_NAMES})(?:\\s+[^>]*)?\\s*/?>`,
  'gi'
);

function decodeHtmlEntities(text) {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, ' and ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function isTableSeparatorLine(line) {
  return TABLE_SEPARATOR_RE.test(line) || SINGLE_COL_SEPARATOR_RE.test(line);
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);

  const cells = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function cleanInlineFragment(raw) {
  let text = raw;

  // Handle inline HTML line breaks inside cells/lines nicely.
  text = text.replace(/<br\s*\/?>/gi, ', ');
  text = text.replace(KNOWN_HTML_TAG_RE, ' ');
  text = decodeHtmlEntities(text);

  // Markdown images: preserve alt text when present.
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');

  // Markdown links: preserve readable label and drop URL.
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

  // Inline code: unwrap content.
  text = text.replace(/`([^`]+)`/g, '$1');

  // Bold + italic, bold, strikethrough, italic (underscore rules avoid breaking snake_case).
  text = text.replace(/~~([^~]+)~~/g, '$1');
  text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '$1');
  text = text.replace(/(?<!\w)___(?!\s)([^_]+?)(?<!\s)___(?!\w)/g, '$1');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/(?<!\w)__(?!\s)([^_]+?)(?<!\s)__(?!\w)/g, '$1');
  text = text.replace(/(?<!\*)\*(?!\s)([^*]+?)(?<!\s)\*(?!\*)/g, '$1');
  text = text.replace(/(?<!\w)_(?!\s)([^_]+?)(?<!\s)_(?!\w)/g, '$1');

  // Drop bare URLs.
  text = text.replace(/https?:\/\/\S+/gi, '');
  text = text.replace(/\bwww\.\S+/gi, '');

  // Strip stray markdown formatting tokens without touching hyphens in words or snake_case.
  text = text.replace(/[*`~]+/g, '');
  text = text.replace(/(?<!\w)_+|_+(?!\w)/g, '');
  text = text.replace(/\|+/g, ', ');

  // Normalize punctuation separators.
  text = text.replace(/\s*[•·—–]\s*/g, ', ');
  text = text.replace(/\s{2,}/g, ' ').trim();
  text = text.replace(/^[,;:\s]+|[,;\s]+$/g, '');

  return text;
}

function formatTableBlock(headerLine, rowLines) {
  const headers = splitTableRow(headerLine).map((cell) =>
    cleanInlineFragment(cell).replace(/\.+$/g, '').trim()
  );

  const spokenRows = [];

  for (const rowLine of rowLines) {
    const cells = splitTableRow(rowLine).map((cell) =>
      cleanInlineFragment(cell).replace(/\.+$/g, '').trim()
    );

    const nonEmptyCells = cells.filter(Boolean);
    if (nonEmptyCells.length === 0) continue;

    let spokenRow = '';
    if (cells.length === 2 && cells[0] && cells[1]) {
      spokenRow = `${cells[0]}: ${cells[1]}`;
    } else {
      const paired = [];
      for (let i = 0; i < cells.length; i += 1) {
        const value = cells[i];
        if (!value) continue;
        const header = headers[i];
        paired.push(header ? `${header}: ${value}` : value);
      }
      spokenRow = paired.join(', ');
    }

    if (spokenRow) {
      spokenRows.push(/[.!?]$/.test(spokenRow) ? spokenRow : `${spokenRow}.`);
    }
  }

  if (spokenRows.length > 0) {
    return spokenRows.join(' ');
  }

  const fallbackHeaders = headers.filter(Boolean).join(', ');
  return fallbackHeaders ? `${fallbackHeaders}.` : '';
}

function normalizePunctuationAndWhitespace(text) {
  return text
    // Remove leftover inline horizontal rules or long dash runs.
    .replace(/(^|\s)[-*_]{2,}(?=\s|$|[.,!?;:])/g, ' ')
    // Collapse whitespace.
    .replace(/\s+/g, ' ')
    // Clean spaces before punctuation.
    .replace(/\s+([.,!?;:])/g, '$1')
    // Collapse duplicate or conflicting punctuation sequences.
    .replace(/([.,!?;:])\s*,+/g, '$1')
    .replace(/,\s*\./g, '.')
    .replace(/:\s*\./g, '.')
    .replace(/([!?])\s*\./g, '$1')
    .replace(/\.{2,}/g, '.')
    .replace(/,{2,}/g, ',')
    // Ensure a space after sentence/clause punctuation followed by a letter (keeps 3.7 and Salescode.AI intact).
    .replace(/([,;:!?])([A-Za-z0-9])/g, '$1 $2')
    .replace(/([a-z0-9])\.([A-Z][a-z]{2,})/g, '$1. $2')
    // Remove stray leading/trailing punctuation noise.
    .replace(/^[\s,.;:!?-]+/, '')
    .replace(/[\s,;:]+$/, '')
    .trim();
}

/**
 * Converts Markdown/HTML assistant output into natural, speakable plain text
 * without modifying the original displayed message.
 */
export function cleanTextForSpeech(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return '';
  }

  // Normalize line endings and drop fenced code blocks cleanly.
  let prepared = rawText.replace(/\r\n?/g, '\n');
  prepared = prepared.replace(/```[\s\S]*?```/g, '\n');

  const lines = prepared.split('\n');
  const segments = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) continue;

    // Skip horizontal rules (---, ***, ___, - - -).
    if (HORIZONTAL_RULE_RE.test(trimmed)) continue;

    // Skip standalone Markdown table separator rows.
    if (isTableSeparatorLine(trimmed)) continue;

    // Detect Markdown table block: header line + separator row + body rows.
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headerLine = line;
      i += 2; // Advance past header and separator row.
      const rowLines = [];
      while (i < lines.length) {
        const candidate = lines[i];
        if (!candidate.trim() || !candidate.includes('|')) break;
        if (!isTableSeparatorLine(candidate)) {
          rowLines.push(candidate);
        }
        i += 1;
      }
      i -= 1; // Compensate for outer loop increment.

      const spokenTable = formatTableBlock(headerLine, rowLines);
      if (spokenTable) segments.push(spokenTable);
      continue;
    }

    // Handle block-level HTML line breaks and strip known HTML tags safely
    // (preserving technical generics such as List<String>).
    const subLines = trimmed
      .replace(KNOWN_HTML_BLOCK_BREAK_RE, '\n')
      .replace(KNOWN_HTML_TAG_RE, ' ')
      .split('\n');

    for (const subLine of subLines) {
      let working = subLine.trim();
      if (!working) continue;

      // Remove blockquote prefix.
      working = working.replace(/^>\s?/, '');

      // Remove ATX heading syntax (# ... ######) and trailing hashes.
      working = working.replace(/^#{1,6}\s+/, '').replace(/\s+#+\s*$/, '');

      // Remove unordered bullet markers and task checkboxes.
      working = working.replace(/^[-*+•◦▪▸►]\s+(?:\[[ xX]\]\s+)?/, '');

      // Clean inline markdown, links, entities, and stray pipes.
      const cleanedLine = cleanInlineFragment(working);
      if (!cleanedLine) continue;

      // Ensure lines that don't end with sentence punctuation pause naturally.
      segments.push(/[.!?:]$/.test(cleanedLine) ? cleanedLine : `${cleanedLine}.`);
    }
  }

  return normalizePunctuationAndWhitespace(segments.join(' '));
}

export default cleanTextForSpeech;
