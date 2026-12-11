export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function requiredText(value: unknown, label: string, max = 120) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new HttpError(400, label + ' must contain 1–' + max + ' characters.');
  }
  return value.trim();
}

export function emailAddress(value: unknown) {
  const email = requiredText(value, 'Email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email.');
  return email;
}

export function passwordText(value: unknown) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 128) {
    throw new HttpError(400, 'Password must contain 8–128 characters.');
  }
  return value;
}

export const maxSeats = 1_000_000;

export function count(value: unknown, label: string, min = 1) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > maxSeats) {
    throw new HttpError(400, label + ' must be a whole number between ' + min + ' and ' + maxSeats + '.');
  }
  return value;
}

export function cents(value: unknown) {
  if (typeof value !== 'number' || !/^\d+(\.\d{1,2})?$/.test(String(value)) || value > 1_000_000) {
    throw new HttpError(400, 'Price must be between 0 and 1,000,000 with at most two decimal places.');
  }
  return Math.round(value * 100);
}

export function timestamp(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value)) {
    throw new HttpError(400, 'Use an ISO UTC date and time.');
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 19) !== value.slice(0, 19)) {
    throw new HttpError(400, 'Enter a valid date and time.');
  }
  return time;
}

export function eventInput(body: Record<string, unknown> = {}) {
  return [
    requiredText(body.code, 'Event code', 30).toUpperCase(), requiredText(body.name, 'Event name'),
    requiredText(body.venue, 'Venue'), requiredText(body.category, 'Category', 60),
    timestamp(body.startsAt), cents(body.price), count(body.seats, 'Seats', 0),
  ] as const;
}

export function optionalPrice(value: unknown, fallback: number) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+(\.\d{1,2})?$/.test(value)) {
    throw new HttpError(400, 'Enter a valid price filter.');
  }
  return cents(Number(value));
}

export function dateBound(value: unknown, end: boolean) {
  if (value === undefined) return end ? Number.MAX_SAFE_INTEGER : Number.MIN_SAFE_INTEGER;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return timestamp(value + (end ? 'T23:59:59.999Z' : 'T00:00:00Z'));
  }
  return timestamp(value);
}
