/**
 * Files travel in chat text as `[name](</absolute/path>)` links to paths on
 * the computer, in both directions.
 */
export interface FileLink {
  name: string;
  path: string;
}

const FILE_LINK = /\[([^\]\n]+)\]\((?:<(\/[^>\n]+)>|(\/[^)\s]+))\)/g;
const FILE_LINK_LINE = /^\s*\[[^\]\n]+\]\((?:<\/[^>\n]+>|\/[^)\s]+)\)\s*$/;

export function fileLink(name: string, path: string): string {
  return `[${name.replace(/[[\]\n]/g, ' ')}](<${path}>)`;
}

/** Distinct file links in `text`, in order. */
export function fileLinks(text: string): FileLink[] {
  const links = new Map<string, FileLink>();
  for (const match of text.matchAll(FILE_LINK)) {
    const path = match[2] ?? match[3];
    if (!links.has(path)) links.set(path, { name: match[1], path });
  }
  return [...links.values()];
}

/** `text` without the lines that are only a file link. */
export function withoutFileLinkLines(text: string): string {
  return text
    .split('\n')
    .filter((line) => !FILE_LINK_LINE.test(line))
    .join('\n')
    .trim();
}
