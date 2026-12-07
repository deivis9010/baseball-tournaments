// DRILL ONLY (H5): untested, branchy code that must make the coverage thresholds fail.
// This branch is never merged.
export function drillClassify(value: number, mode: string): string {
  if (value < 0) {
    if (mode === 'strict') return 'negative-strict';
    if (mode === 'loose') return 'negative-loose';
    return 'negative';
  }
  if (value === 0) return mode === 'strict' ? 'zero-strict' : 'zero';
  if (value < 10) {
    switch (mode) {
      case 'a':
        return 'small-a';
      case 'b':
        return 'small-b';
      case 'c':
        return 'small-c';
      default:
        return 'small';
    }
  }
  if (value < 100) {
    const tens = Math.floor(value / 10);
    if (tens % 2 === 0) return `even-tens-${String(tens)}`;
    return `odd-tens-${String(tens)}`;
  }
  if (value < 1000) {
    let total = 0;
    for (let i = 0; i < value; i += 100) {
      total += i % 3 === 0 ? 1 : 2;
    }
    return total > 10 ? 'many' : 'few';
  }
  return 'huge';
}

export function drillScore(items: readonly number[], bonus: boolean): number {
  let score = 0;
  for (const item of items) {
    if (item > 50) score += 3;
    else if (item > 20) score += 2;
    else if (item > 0) score += 1;
    else score -= 1;
  }
  if (bonus && score > 10) score *= 2;
  else if (bonus) score += 5;
  return score < 0 ? 0 : score;
}

export function drillLabel(score: number): string {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}
