import {
  type CreateVenueRequest,
  type GeoLocation,
  type UpdateVenueRequest,
  VENUE_LIMITS,
  type VenueResponse,
} from '@baseball-tournaments/contracts/baseball';
import { textLength } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../core/http/error-codes';
import { isValidationErrorDetails } from '../../core/http/is-validation-error-details';
import type { TranslateFunction } from '../../core/i18n/types';

/** Values of the venue form, as typed (not trimmed yet). Coordinates are text until they are checked. */
export interface VenueFormValues {
  readonly name: string;
  readonly address: string;
  readonly latitude: string;
  readonly longitude: string;
}

export const EMPTY_VENUE_FORM: VenueFormValues = { name: '', address: '', latitude: '', longitude: '' };

/** What is wrong with each field, as the form shows it next to the field. */
export type VenueNameProblem = 'required' | 'maxLength';
export type AddressProblem = 'maxLength';
/** `invalid`: not a decimal number in the range; `missing`: the other coordinate is there but this one is not. */
export type CoordinateProblem = 'invalid' | 'missing';

export interface VenueFormProblems {
  readonly name?: VenueNameProblem;
  readonly address?: AddressProblem;
  readonly latitude?: CoordinateProblem;
  readonly longitude?: CoordinateProblem;
}

/** The fields of the form, in the order they are shown (the first with a problem gets the focus). */
export const VENUE_FIELDS = ['name', 'address', 'latitude', 'longitude'] as const;

export type VenueField = (typeof VENUE_FIELDS)[number];

export type CoordinateField = 'latitude' | 'longitude';

/**
 * A plain decimal number: optional sign, digits, and an optional fraction after a point or a comma
 * (a phone keyboard in Spanish types a comma). No exponent, `Infinity` or hex, which `Number` accepts.
 */
const DECIMAL_PATTERN = /^[-+]?\d+(?:[.,]\d+)?$/;

/** The coordinate a text means, or `undefined` when it is not a decimal number inside the range of the contracts. */
export function parseCoordinate(text: string, field: CoordinateField): number | undefined {
  const trimmed = text.trim();
  if (!DECIMAL_PATTERN.test(trimmed)) {
    return undefined;
  }
  const value = Number(trimmed.replace(',', '.'));
  const { min, max } = VENUE_LIMITS[field];
  return Number.isFinite(value) && value >= min && value <= max ? value : undefined;
}

/** Whether a value is a coordinate the contracts accept: a finite number inside the range. */
function isCoordinate(value: number, field: CoordinateField): boolean {
  const { min, max } = VENUE_LIMITS[field];
  return Number.isFinite(value) && value >= min && value <= max;
}

/**
 * Link to the venue on OpenStreetMap, built only from numbers checked against the ranges of the
 * contracts; `undefined` when the venue has no location or a value is out of range, so no link shows.
 */
export function venueMapUrl(location: GeoLocation | undefined): string | undefined {
  if (
    location === undefined ||
    !isCoordinate(location.latitude, 'latitude') ||
    !isCoordinate(location.longitude, 'longitude')
  ) {
    return undefined;
  }
  const latitude = String(location.latitude);
  const longitude = String(location.longitude);
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;
}

/** The values of an existing venue, to edit them. A missing address or location is an empty field. */
export function venueFormValuesOf(venue: VenueResponse): VenueFormValues {
  return {
    name: venue.name,
    address: venue.address ?? '',
    latitude: venue.location === undefined ? '' : String(venue.location.latitude),
    longitude: venue.location === undefined ? '' : String(venue.location.longitude),
  };
}

function coordinateProblem(own: string, other: string, field: CoordinateField): CoordinateProblem | undefined {
  if (own.trim() === '') {
    return other.trim() === '' ? undefined : 'missing';
  }
  return parseCoordinate(own, field) === undefined ? 'invalid' : undefined;
}

/**
 * Checks the limits of the contracts before sending (`VENUE_LIMITS`), on the trimmed values and
 * counted with `textLength`, as the API does. Both coordinates go together. Only a convenience: the
 * API checks everything again.
 */
export function checkVenueForm(values: VenueFormValues): VenueFormProblems {
  const name = values.name.trim();
  let nameProblem: VenueNameProblem | undefined;
  if (textLength(name) < VENUE_LIMITS.name.minLength) {
    nameProblem = 'required';
  } else if (textLength(name) > VENUE_LIMITS.name.maxLength) {
    nameProblem = 'maxLength';
  }
  const latitude = coordinateProblem(values.latitude, values.longitude, 'latitude');
  const longitude = coordinateProblem(values.longitude, values.latitude, 'longitude');
  return {
    ...(nameProblem === undefined ? {} : { name: nameProblem }),
    ...(textLength(values.address.trim()) > VENUE_LIMITS.address.maxLength ? { address: 'maxLength' as const } : {}),
    ...(latitude === undefined ? {} : { latitude }),
    ...(longitude === undefined ? {} : { longitude }),
  };
}

/** The first field with a problem, or `undefined` when the form is valid. */
export function firstVenueProblemField(problems: VenueFormProblems): VenueField | undefined {
  return VENUE_FIELDS.find((field) => problems[field] !== undefined);
}

/** The location of checked values: both coordinates, or `undefined` when both are empty. */
function locationOf(values: VenueFormValues): GeoLocation | undefined {
  const latitude = parseCoordinate(values.latitude, 'latitude');
  const longitude = parseCoordinate(values.longitude, 'longitude');
  return latitude === undefined || longitude === undefined ? undefined : { latitude, longitude };
}

/** Body of the create request: trimmed values, an empty address or location left out. */
export function toCreateVenueRequest(values: VenueFormValues): CreateVenueRequest {
  const address = values.address.trim();
  const location = locationOf(values);
  return {
    name: values.name.trim(),
    ...(address === '' ? {} : { address }),
    ...(location === undefined ? {} : { location }),
  };
}

function sameLocation(a: GeoLocation | undefined, b: GeoLocation | undefined): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }
  return a.latitude === b.latitude && a.longitude === b.longitude;
}

/**
 * Body of the update request: only the fields that changed, trimmed. A cleared address is sent as
 * `''` and cleared coordinates as `location: null`, which the API reads as "remove it". `undefined`
 * when nothing changed.
 */
export function toUpdateVenueRequest(venue: VenueResponse, values: VenueFormValues): UpdateVenueRequest | undefined {
  const name = values.name.trim();
  const address = values.address.trim();
  const location = locationOf(values);
  const body: UpdateVenueRequest = {
    ...(name === venue.name ? {} : { name }),
    ...(address === (venue.address ?? '') ? {} : { address }),
    ...(sameLocation(location, venue.location) ? {} : { location: location ?? null }),
  };
  return Object.keys(body).length === 0 ? undefined : body;
}

/**
 * The problem of one field from the constraint names the API reports on it (`isNotEmpty`,
 * `minLength`, `maxLength`; `isNumber`, `min`, `max` on `location.latitude` / `location.longitude`);
 * none for a field or rule the form does not know.
 */
function apiProblems(field: string, constraints: readonly string[]): VenueFormProblems {
  switch (field) {
    case 'name':
      if (constraints.includes('isNotEmpty') || constraints.includes('minLength')) {
        return { name: 'required' };
      }
      return constraints.includes('maxLength') ? { name: 'maxLength' } : {};
    case 'address':
      return constraints.includes('maxLength') ? { address: 'maxLength' } : {};
    case 'location.latitude':
      return constraints.length > 0 ? { latitude: 'invalid' } : {};
    case 'location.longitude':
      return constraints.length > 0 ? { longitude: 'invalid' } : {};
    default:
      return {};
  }
}

/**
 * The problems the API reports on the form's fields (`400 VALIDATION_FAILED` with `details.fields`),
 * or `undefined` when the error is anything else or names no known field and rule; then the caller
 * shows it as a general error (for example `VENUE_NAME_TAKEN`).
 */
export function venueProblemsOf(error: unknown): VenueFormProblems | undefined {
  if (
    !(error instanceof ApiError) ||
    error.code !== WEB_ERROR_CODES.VALIDATION_FAILED ||
    !isValidationErrorDetails(error.details)
  ) {
    return undefined;
  }
  let problems: VenueFormProblems = {};
  for (const { field, constraints } of error.details.fields) {
    // The first report of a field wins; the API sends each field once.
    problems = { ...apiProblems(field, constraints), ...problems };
  }
  return firstVenueProblemField(problems) === undefined ? undefined : problems;
}

/** Text of a problem of a field, with the limits of the contracts; `undefined` without a problem. */
export function venueProblemText(
  field: VenueField,
  problems: VenueFormProblems,
  t: TranslateFunction,
): string | undefined {
  switch (field) {
    case 'name':
      if (problems.name === undefined) {
        return undefined;
      }
      return problems.name === 'required'
        ? t('venues.form.problems.nameRequired')
        : t('venues.form.problems.nameMaxLength', { max: VENUE_LIMITS.name.maxLength });
    case 'address':
      return problems.address === undefined
        ? undefined
        : t('venues.form.problems.addressMaxLength', { max: VENUE_LIMITS.address.maxLength });
    case 'latitude':
    case 'longitude': {
      const problem = problems[field];
      if (problem === undefined) {
        return undefined;
      }
      const { min, max } = VENUE_LIMITS[field];
      return problem === 'missing'
        ? t('venues.form.problems.coordinatesTogether')
        : t(field === 'latitude' ? 'venues.form.problems.latitudeInvalid' : 'venues.form.problems.longitudeInvalid', {
            min,
            max,
          });
    }
  }
}
