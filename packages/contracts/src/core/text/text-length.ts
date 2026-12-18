/**
 * Length of a text as every layer counts it for its limits: Unicode code points, what
 * `Array.from(value).length` returns. An emoji outside the BMP is 1 (not 2 UTF-16 units), an accented
 * letter typed as one character is 1, and every part of a sequence counts: "❤️" (heart plus variation
 * selector) is 2 and a ZWJ family emoji is the sum of its people and joiners.
 *
 * The web forms, the API DTOs (`@MinTextLength`/`@MaxTextLength`) and the Mongoose schemas
 * (`textLengthValidators`) all use it, so a value that passes one layer never fails another.
 */
export function textLength(value: string): number {
  let count = 0;
  for (const _codePoint of value) count += 1;
  return count;
}
