// Minimal parser of the Cloudflare Pages `_headers` file (public/_headers), so `vite preview` and the
// tests use the same policy as production instead of a copy that could drift.
// Format: a line starting at column 0 is a URL pattern; the indented `Name: value` lines below it are
// its headers; lines starting with `#` are comments; blank lines are ignored. A header repeated in the
// same rule is joined with ", ", like Pages does. Detaching a header (`! Name`) is not supported and
// throws, so an unsupported line never passes silently.

export interface HeaderRule {
  readonly pattern: string;
  readonly headers: Readonly<Record<string, string>>;
}

interface RuleDraft {
  readonly pattern: string;
  readonly headers: Map<string, { name: string; value: string }>;
}

const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

function toRule(draft: RuleDraft): HeaderRule {
  const headers: Record<string, string> = {};
  for (const { name, value } of draft.headers.values()) {
    headers[name] = value;
  }
  return { pattern: draft.pattern, headers };
}

function parseHeaderLine(line: string, lineNumber: number): { name: string; value: string } {
  if (line.startsWith('!')) {
    throw new Error(`_headers line ${String(lineNumber)}: detaching headers is not supported`);
  }
  const colon = line.indexOf(':');
  if (colon === -1) {
    throw new Error(`_headers line ${String(lineNumber)}: expected "Name: value"`);
  }
  const name = line.slice(0, colon).trim();
  const value = line.slice(colon + 1).trim();
  if (!HEADER_NAME.test(name) || value === '') {
    throw new Error(`_headers line ${String(lineNumber)}: invalid header name or empty value`);
  }
  return { name, value };
}

export function parseHeadersFile(content: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let current: RuleDraft | undefined;

  content.split(/\r?\n/).forEach((rawLine, index) => {
    const lineNumber = index + 1;
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) {
      return;
    }
    const indented = /^\s/.test(rawLine);
    if (!indented) {
      if (!line.startsWith('/') && !line.startsWith('https://')) {
        throw new Error(`_headers line ${String(lineNumber)}: a URL pattern must start with "/" or "https://"`);
      }
      if (current) {
        rules.push(toRule(current));
      }
      current = { pattern: line, headers: new Map() };
      return;
    }
    if (!current) {
      throw new Error(`_headers line ${String(lineNumber)}: header before any URL pattern`);
    }
    const header = parseHeaderLine(line, lineNumber);
    const key = header.name.toLowerCase();
    const existing = current.headers.get(key);
    current.headers.set(key, existing ? { name: existing.name, value: `${existing.value}, ${header.value}` } : header);
  });

  if (current) {
    rules.push(toRule(current));
  }
  return rules;
}

/** Headers of the rule written exactly as `pattern` (no wildcard matching), or an empty object. */
export function headersForPattern(rules: readonly HeaderRule[], pattern: string): Readonly<Record<string, string>> {
  return rules.find((rule) => rule.pattern === pattern)?.headers ?? {};
}
