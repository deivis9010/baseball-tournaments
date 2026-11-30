import { ValidateBy, type ValidationOptions } from 'class-validator';

export const IS_ORIGIN = 'isOrigin';

/**
 * True when the value is a bare http(s) origin: scheme, host and optional port, with no
 * credentials, path, trailing slash, query or fragment. The WHATWG URL serializes the
 * origin in canonical form, so any extra part (or a non-canonical spelling) makes it differ.
 * A host with `*` is rejected too: CORS matches exact origins and has no partial wildcards.
 */
export function isOrigin(value: unknown): boolean {
  if (typeof value !== 'string' || !URL.canParse(value)) return false;
  const url = new URL(value);
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value && !url.host.includes('*');
}

export function IsOrigin(validationOptions?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: IS_ORIGIN,
      validator: {
        validate: (value: unknown): boolean => isOrigin(value),
        defaultMessage: (): string => '$property must contain http(s) origins only',
      },
    },
    validationOptions,
  );
}
