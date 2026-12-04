import { ValidationError } from './validation.js';

export function parsePoint(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(`${field} must be a GeoJSON Point.`);
  }
  if (value.type !== 'Point') {
    throw new ValidationError(`${field} must be a GeoJSON Point.`);
  }

  const coordinates = value.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length !== 2) {
    throw new ValidationError(`${field} must have exactly two coordinates.`);
  }

  const [longitude, latitude] = coordinates;
  if (typeof longitude !== 'number' || !Number.isFinite(longitude)) {
    throw new ValidationError(`${field} longitude must be a number.`);
  }
  if (typeof latitude !== 'number' || !Number.isFinite(latitude)) {
    throw new ValidationError(`${field} latitude must be a number.`);
  }
  if (longitude < -180 || longitude > 180) {
    throw new ValidationError(`${field} longitude must be between -180 and 180.`);
  }
  if (latitude < -90 || latitude > 90) {
    throw new ValidationError(`${field} latitude must be between -90 and 90.`);
  }

  return { type: 'Point', coordinates: [longitude, latitude] };
}
