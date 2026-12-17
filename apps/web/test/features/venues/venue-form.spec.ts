import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import type { TranslateFunction } from '../../../src/core/i18n/types';
import {
  checkVenueForm,
  EMPTY_VENUE_FORM,
  parseCoordinate,
  toCreateVenueRequest,
  toUpdateVenueRequest,
  venueFormValuesOf,
  venueMapUrl,
  venueProblemsOf,
  venueProblemText,
} from '../../../src/features/venues/venue-form';
import { buildVenue } from '../../builders/venue-response';

function validationError(fields: { field: string; constraints: string[] }[]) {
  return new ApiError({ status: 400, code: 'VALIDATION_FAILED', details: { fields } });
}

const LOCATED = buildVenue({ address: 'Fake Street 1', location: { latitude: 20.97, longitude: -89.62 } });

/** Echoes the key and its params, so the test sees which text and limits were chosen. */
const echo: TranslateFunction = (key, params) => `${key} ${JSON.stringify(params ?? {})}`;

describe('venue form', () => {
  describe('parseCoordinate', () => {
    it.each([
      ['20.97', 20.97],
      [' -89,62 ', -89.62],
      ['+90', 90],
      ['0', 0],
    ])('reads the longitude %j as %s', (text, value) => {
      const parsed = parseCoordinate(text, 'longitude');

      expect(parsed).toBe(value);
    });

    it.each(['', 'abc', '1e2', 'Infinity', '0x10', '20.', '.5', '90.0001'])('rejects the latitude %j', (text) => {
      const parsed = parseCoordinate(text, 'latitude');

      expect(parsed).toBeUndefined();
    });

    it('accepts a longitude up to 180 but not beyond', () => {
      expect(parseCoordinate('-180', 'longitude')).toBe(-180);
      expect(parseCoordinate('180.5', 'longitude')).toBeUndefined();
    });
  });

  describe('venueMapUrl', () => {
    it('builds an OpenStreetMap link from the coordinates', () => {
      const url = venueMapUrl({ latitude: 20.97, longitude: -89.62 });

      expect(url).toBe('https://www.openstreetmap.org/?mlat=20.97&mlon=-89.62#map=17/20.97/-89.62');
    });

    it.each([
      undefined,
      { latitude: 91, longitude: 0 },
      { latitude: 0, longitude: -181 },
      { latitude: Number.NaN, longitude: 0 },
      { latitude: 0, longitude: Number.POSITIVE_INFINITY },
    ])('gives no link for %j', (location) => {
      const url = venueMapUrl(location);

      expect(url).toBeUndefined();
    });
  });

  describe('checkVenueForm', () => {
    it('accepts a name without address or location', () => {
      const problems = checkVenueForm({ ...EMPTY_VENUE_FORM, name: 'Fake Ballpark' });

      expect(problems).toEqual({});
    });

    it('requires a name and limits name and address, counting code points', () => {
      const empty = checkVenueForm({ ...EMPTY_VENUE_FORM, name: '  ' });
      const long = checkVenueForm({ ...EMPTY_VENUE_FORM, name: 'a'.repeat(81), address: '⚾'.repeat(201) });
      const atLimit = checkVenueForm({ ...EMPTY_VENUE_FORM, name: '\u{1F600}'.repeat(80), address: 'a'.repeat(200) });

      expect(empty).toEqual({ name: 'required' });
      expect(long).toEqual({ name: 'maxLength', address: 'maxLength' });
      expect(atLimit).toEqual({});
    });

    it('asks for both coordinates together', () => {
      const onlyLatitude = checkVenueForm({ ...EMPTY_VENUE_FORM, name: 'Fake', latitude: '20.97' });
      const onlyLongitude = checkVenueForm({ ...EMPTY_VENUE_FORM, name: 'Fake', longitude: '-89.62' });

      expect(onlyLatitude).toEqual({ longitude: 'missing' });
      expect(onlyLongitude).toEqual({ latitude: 'missing' });
    });

    it('rejects coordinates that are not numbers in the range', () => {
      const problems = checkVenueForm({ ...EMPTY_VENUE_FORM, name: 'Fake', latitude: '95', longitude: 'west' });

      expect(problems).toEqual({ latitude: 'invalid', longitude: 'invalid' });
    });
  });

  describe('requests', () => {
    it('creates with trimmed values, leaving out an empty address and location', () => {
      const body = toCreateVenueRequest({ ...EMPTY_VENUE_FORM, name: ' Fake Ballpark ', address: '  ' });

      expect(body).toEqual({ name: 'Fake Ballpark' });
    });

    it('creates with the address and both coordinates as numbers', () => {
      const body = toCreateVenueRequest({
        name: 'Fake Ballpark',
        address: 'Fake Street 1',
        latitude: '20,97',
        longitude: '-89.62',
      });

      expect(body).toEqual({
        name: 'Fake Ballpark',
        address: 'Fake Street 1',
        location: { latitude: 20.97, longitude: -89.62 },
      });
    });

    it('edits the values of a venue as text', () => {
      const values = venueFormValuesOf(LOCATED);

      expect(values).toEqual({
        name: 'Fake Ballpark',
        address: 'Fake Street 1',
        latitude: '20.97',
        longitude: '-89.62',
      });
      expect(venueFormValuesOf(buildVenue())).toEqual({ ...EMPTY_VENUE_FORM, name: 'Fake Ballpark' });
    });

    it('sends nothing when nothing changed', () => {
      const body = toUpdateVenueRequest(LOCATED, venueFormValuesOf(LOCATED));

      expect(body).toBeUndefined();
    });

    it('removes a cleared address with an empty string and cleared coordinates with null', () => {
      const body = toUpdateVenueRequest(LOCATED, {
        ...venueFormValuesOf(LOCATED),
        address: '',
        latitude: '',
        longitude: '',
      });

      expect(body).toEqual({ address: '', location: null });
    });

    it('sends the whole location when one coordinate changed', () => {
      const body = toUpdateVenueRequest(LOCATED, { ...venueFormValuesOf(LOCATED), longitude: '-89.6' });

      expect(body).toEqual({ location: { latitude: 20.97, longitude: -89.6 } });
    });

    it('adds a location to a venue without one', () => {
      const venue = buildVenue();

      const body = toUpdateVenueRequest(venue, { ...venueFormValuesOf(venue), latitude: '1', longitude: '2' });

      expect(body).toEqual({ location: { latitude: 1, longitude: 2 } });
    });
  });

  describe('venueProblemsOf', () => {
    it('maps the rules the API reports to the fields', () => {
      const problems = venueProblemsOf(
        validationError([
          { field: 'name', constraints: ['isNotEmpty'] },
          { field: 'address', constraints: ['maxLength'] },
          { field: 'location.latitude', constraints: ['max'] },
          { field: 'location.longitude', constraints: ['isNumber'] },
        ]),
      );

      expect(problems).toEqual({ name: 'required', address: 'maxLength', latitude: 'invalid', longitude: 'invalid' });
    });

    it('reads a too long name', () => {
      expect(venueProblemsOf(validationError([{ field: 'name', constraints: ['maxLength'] }]))).toEqual({
        name: 'maxLength',
      });
    });

    it.each([
      new ApiError({ status: 409, code: 'VENUE_NAME_TAKEN' }),
      validationError([{ field: 'location', constraints: ['isObject'] }]),
      validationError([{ field: 'name', constraints: ['isString'] }]),
      validationError([{ field: 'address', constraints: ['isString'] }]),
      validationError([{ field: 'location.latitude', constraints: [] }]),
      validationError([{ field: 'location.longitude', constraints: [] }]),
      new Error('boom'),
    ])('leaves %s as a general error', (error) => {
      expect(venueProblemsOf(error)).toBeUndefined();
    });
  });

  describe('venueProblemText', () => {
    it('gives each problem its text with the limits of the contracts', () => {
      expect(venueProblemText('name', {}, echo)).toBeUndefined();
      expect(venueProblemText('name', { name: 'required' }, echo)).toBe('venues.form.problems.nameRequired {}');
      expect(venueProblemText('name', { name: 'maxLength' }, echo)).toBe(
        'venues.form.problems.nameMaxLength {"max":80}',
      );
      expect(venueProblemText('address', {}, echo)).toBeUndefined();
      expect(venueProblemText('address', { address: 'maxLength' }, echo)).toBe(
        'venues.form.problems.addressMaxLength {"max":200}',
      );
      expect(venueProblemText('latitude', {}, echo)).toBeUndefined();
      expect(venueProblemText('latitude', { latitude: 'invalid' }, echo)).toBe(
        'venues.form.problems.latitudeInvalid {"min":-90,"max":90}',
      );
      expect(venueProblemText('longitude', { longitude: 'invalid' }, echo)).toBe(
        'venues.form.problems.longitudeInvalid {"min":-180,"max":180}',
      );
      expect(venueProblemText('longitude', { longitude: 'missing' }, echo)).toBe(
        'venues.form.problems.coordinatesTogether {}',
      );
    });
  });
});
