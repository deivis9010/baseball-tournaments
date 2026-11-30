/** Lists the dot paths of every leaf of a nested messages object, sorted, to compare locales. */
export function collectKeyPaths(tree: object, prefix = ''): string[] {
  return Object.entries(tree)
    .flatMap(([key, value]: [string, unknown]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      return typeof value === 'object' && value !== null ? collectKeyPaths(value, path) : [path];
    })
    .sort();
}
