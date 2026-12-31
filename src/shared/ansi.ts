export interface AnsiSegment {
  text: string;
  color?: string;
  bold?: boolean;
  dim?: boolean;
}

const SGR_FG_COLORS: Record<number, string> = {
  30: '#64748b',
  31: '#f87171',
  32: '#34d399',
  33: '#fbbf24',
  34: '#60a5fa',
  35: '#c084fc',
  36: '#22d3ee',
  37: '#e2e8f0',
  90: '#64748b',
  91: '#fca5a5',
  92: '#6ee7b7',
  93: '#fde68a',
  94: '#93c5fd',
  95: '#d8b4fe',
  96: '#67e8f9',
  97: '#f8fafc'
};

// eslint-disable-next-line no-control-regex
const ANSI_TOKEN_REGEX = /\x1B\[([0-9;]*)m|\x1B\[[0-?]*[ -/]*[@-~]/g;

export function parseAnsiSegments(input: string): AnsiSegment[] {
  const segments: AnsiSegment[] = [];
  let currentColor: string | undefined;
  let bold = false;
  let dim = false;
  let lastIndex = 0;

  ANSI_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = ANSI_TOKEN_REGEX.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: input.slice(lastIndex, match.index),
        color: currentColor,
        bold,
        dim
      });
    }
    lastIndex = ANSI_TOKEN_REGEX.lastIndex;

    if (match[1] !== undefined) {
      const codes = match[1]
        .split(';')
        .filter((s) => s.length > 0)
        .map(Number);
      if (codes.length === 0) {
        currentColor = undefined;
        bold = false;
        dim = false;
      } else {
        for (const code of codes) {
          if (code === 0) {
            currentColor = undefined;
            bold = false;
            dim = false;
          } else if (code === 1) {
            bold = true;
          } else if (code === 2) {
            dim = true;
          } else if (code === 22) {
            bold = false;
            dim = false;
          } else if (code === 39) {
            currentColor = undefined;
          } else if (SGR_FG_COLORS[code]) {
            currentColor = SGR_FG_COLORS[code];
          }
        }
      }
    }
  }

  if (lastIndex < input.length) {
    segments.push({
      text: input.slice(lastIndex),
      color: currentColor,
      bold,
      dim
    });
  }

  return segments;
}
