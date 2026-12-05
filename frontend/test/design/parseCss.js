import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Comments carry braces and commas, so they are removed before the selector
// parser runs. The parser is deliberately shallow: it only needs declaration
// blocks for a stylesheet this project owns.
export function readStyles() {
  return readFileSync(fileURLToPath(new URL('../../src/styles.css', import.meta.url)), 'utf8');
}

export function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

export function ruleBlocks(css = readStyles()) {
  const pattern = /(?:^|\n)([^{}\n][^{}]*?)\{([^}]*)\}/g;
  const blocks = [];
  const source = stripComments(css);
  let match;
  while ((match = pattern.exec(source)) !== null) {
    blocks.push({
      selectors: match[1]
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean),
      body: match[2],
    });
  }
  return blocks;
}

// Returns the declarations inside :root, keyed without the leading `--`.
export function rootTokens(css = readStyles()) {
  const source = stripComments(css);
  const start = source.indexOf(':root');
  if (start === -1) return {};

  const open = source.indexOf('{', start);
  let depth = 0;
  let end = open;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) {
        end = index;
        break;
      }
    }
  }

  const body = source.slice(open + 1, end);
  const tokens = {};
  for (const match of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

export function hexToRgb(hex) {
  let value = String(hex).replace('#', '').trim();
  if (value.length === 3) {
    value = value
      .split('')
      .map((char) => char + char)
      .join('');
  }
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16));
}

function channel(value) {
  const normalised = value / 255;
  return normalised <= 0.03928 ? normalised / 12.92 : ((normalised + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb.map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(foreground, background) {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  if (first === null || second === null) return null;
  const [high, low] = first > second ? [first, second] : [second, first];
  return (high + 0.05) / (low + 0.05);
}
