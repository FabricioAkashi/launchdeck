import React from 'react';
import { parseAnsiSegments } from '@shared/ansi';

export { parseAnsiSegments };

const URL_SPLIT_REGEX = /(https?:\/\/[^\s"'<>)\]]+)/g;

function renderTextWithLinks(
  text: string,
  onOpenUrl: (url: string) => void,
  keyPrefix: string
): React.ReactNode {
  const parts = text.split(URL_SPLIT_REGEX);
  if (parts.length === 1) return text;
  return parts.map((part, idx) => {
    if (part.startsWith('http://') || part.startsWith('https://')) {
      const cleanUrl = part.replace(/[.,;]+$/, '');
      return (
        <button
          key={`${keyPrefix}-${idx}`}
          type="button"
          onClick={() => onOpenUrl(cleanUrl)}
          className="underline decoration-sky-400/60 hover:text-sky-300 text-sky-400 cursor-pointer"
        >
          {part}
        </button>
      );
    }
    return <React.Fragment key={`${keyPrefix}-${idx}`}>{part}</React.Fragment>;
  });
}

export function AnsiLine({
  text,
  stream,
  onOpenUrl
}: {
  text: string;
  stream: 'stdout' | 'stderr' | 'system';
  onOpenUrl: (url: string) => void;
}) {
  const segments = parseAnsiSegments(text);
  const fallbackColor =
    stream === 'stderr' ? '#fca5a5' : stream === 'system' ? '#6ee7b7' : '#cbd5e1';

  return (
    <span>
      {segments.map((seg, i) => (
        <span
          key={i}
          style={{
            color: seg.color ?? fallbackColor,
            fontWeight: seg.bold ? 600 : undefined,
            opacity: seg.dim ? 0.65 : undefined
          }}
        >
          {renderTextWithLinks(seg.text, onOpenUrl, `${i}`)}
        </span>
      ))}
    </span>
  );
}
