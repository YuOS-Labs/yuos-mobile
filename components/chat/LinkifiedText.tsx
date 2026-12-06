/**
 * LinkifiedText — auto-detects URLs, phone numbers, and addresses in plain text
 * and makes them tappable.
 *
 * - URLs → open in system browser
 * - Phone numbers → open dialer
 * - Addresses → open Google Maps
 */
import { useCallback, useMemo } from 'react';
import { Text, Linking, Platform, type TextStyle } from 'react-native';
import { useThemeColors } from '../../hooks/useThemeColors';

// ── Patterns ────────────────────────────────────────────────────────────
const URL_PATTERN =
  /https?:\/\/[^\s<>\"')\]]+|www\.[^\s<>\"')\]]+/gi;

const PHONE_PATTERN =
  /(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}/g;

// Matches "123 Main St, City, ST 12345" style addresses
const ADDRESS_PATTERN =
  /\d{1,6}\s+[\w\s.]+(?:Street|St|Avenue|Ave|Boulevard|Blvd|Drive|Dr|Road|Rd|Lane|Ln|Court|Ct|Way|Place|Pl|Circle|Cir|Trail|Trl|Parkway|Pkwy|Highway|Hwy)\.?,?\s+[\w\s.]+,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?/gi;

interface Match {
  start: number;
  end: number;
  text: string;
  type: 'url' | 'phone' | 'address';
}

function findAllMatches(text: string): Match[] {
  const matches: Match[] = [];

  // Order matters — addresses first (most specific), then URLs, then phones
  for (const [pattern, type] of [
    [ADDRESS_PATTERN, 'address'],
    [URL_PATTERN, 'url'],
    [PHONE_PATTERN, 'phone'],
  ] as const) {
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(text)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      // Skip if overlaps with an existing match
      const overlaps = matches.some(
        (existing) => start < existing.end && end > existing.start,
      );
      if (!overlaps) {
        matches.push({ start, end, text: m[0], type });
      }
    }
  }

  return matches.sort((a, b) => a.start - b.start);
}

function buildUri(match: Match): string {
  switch (match.type) {
    case 'url': {
      const url = match.text.startsWith('www.') ? `https://${match.text}` : match.text;
      return url;
    }
    case 'phone': {
      const digits = match.text.replace(/[^\d+]/g, '');
      return `tel:${digits}`;
    }
    case 'address': {
      const encoded = encodeURIComponent(match.text);
      return Platform.select({
        ios: `maps://maps.apple.com/?q=${encoded}`,
        default: `https://www.google.com/maps/search/?api=1&query=${encoded}`,
      })!;
    }
  }
}

interface Props {
  children: string;
  style?: TextStyle;
  className?: string;
}

export function LinkifiedText({ children: text, style, className }: Props) {
  const colors = useThemeColors();

  const linkStyle: TextStyle = useMemo(
    () => ({
      color: colors.primary[600],
      textDecorationLine: 'underline',
    }),
    [colors],
  );

  const handlePress = useCallback((uri: string) => {
    Linking.openURL(uri).catch(() => {});
  }, []);

  const segments = useMemo(() => {
    const matches = findAllMatches(text);
    if (matches.length === 0) return null;

    const parts: { key: string; text: string; uri?: string }[] = [];
    let cursor = 0;

    for (const match of matches) {
      if (match.start > cursor) {
        parts.push({ key: `t${cursor}`, text: text.slice(cursor, match.start) });
      }
      parts.push({
        key: `l${match.start}`,
        text: match.text,
        uri: buildUri(match),
      });
      cursor = match.end;
    }

    if (cursor < text.length) {
      parts.push({ key: `t${cursor}`, text: text.slice(cursor) });
    }

    return parts;
  }, [text]);

  if (!segments) {
    return (
      <Text style={style} className={className}>
        {text}
      </Text>
    );
  }

  return (
    <Text style={style} className={className}>
      {segments.map((seg) =>
        seg.uri ? (
          <Text
            key={seg.key}
            style={linkStyle}
            onPress={() => handlePress(seg.uri!)}
            accessibilityRole="link"
          >
            {seg.text}
          </Text>
        ) : (
          <Text key={seg.key}>{seg.text}</Text>
        ),
      )}
    </Text>
  );
}
