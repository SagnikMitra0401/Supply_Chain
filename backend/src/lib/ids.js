import { ObjectId } from 'mongodb';

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;

export function toObjectId(value) {
  if (value instanceof ObjectId) return value;
  if (typeof value === 'string' && OBJECT_ID_PATTERN.test(value)) return new ObjectId(value);
  return null;
}
