/**
 * Color utilities. Use `withAlpha(hex, 0.15)` instead of string-concatenating
 * an opacity hex suffix like `${color}15` — the latter silently produces the
 * wrong color whenever a token is not a 6-digit hex (e.g. switches to rgb()).
 */

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 1;
  return Math.max(0, Math.min(1, n));
}

export function withAlpha(color: string, alpha: number): string {
  const a = clamp01(alpha);

  // #RGB / #RRGGBB
  if (color.startsWith('#')) {
    let hex = color.slice(1);
    if (hex.length === 3) {
      hex = hex.split('').map((c) => c + c).join('');
    }
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${a})`;
    }
    // #RRGGBBAA — override the alpha
    if (hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${a})`;
    }
  }

  // rgb(r,g,b) → rgba(r,g,b,a)
  const rgbMatch = color.match(/^rgb\((\s*\d+\s*),(\s*\d+\s*),(\s*\d+\s*)\)$/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1].trim()}, ${rgbMatch[2].trim()}, ${rgbMatch[3].trim()}, ${a})`;
  }

  // rgba(...) — replace the alpha
  const rgbaMatch = color.match(/^rgba\((\s*\d+\s*),(\s*\d+\s*),(\s*\d+\s*),\s*[\d.]+\s*\)$/i);
  if (rgbaMatch) {
    return `rgba(${rgbaMatch[1].trim()}, ${rgbaMatch[2].trim()}, ${rgbaMatch[3].trim()}, ${a})`;
  }

  // Fallback — return as-is; the caller should fix the token.
  return color;
}
