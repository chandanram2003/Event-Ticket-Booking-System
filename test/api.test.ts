import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server/app.ts';

const folder = mkdtempSync(join(tmpdir(), 'tickets-'));
const options = {
  path: join(folder, 'test.sqlite'), secret: 'a'.repeat(48),
  adminEmail: 'admin@example.test', adminPassword: 'admin-password',
  now: () => clock,
};
let clock = Date.UTC(2027, 0, 1);
let service: ReturnType<typeof createApp>;
let server: import('node:http').Server;
let base: string, admin: string, buyer: string, other: string;
type EventResponse = { id: number; code: string; seats: number };
type BookingResponse = { id: number; eventId: number; totalPrice: number; tickets: number; status: string; bookedAt: string };
type SessionResponse = { token: string };
const event = {
  code: 'JAZZ', name: 'Jazz Night', venue: 'Studio 1', category: 'Concert',
  startsAt: '2027-02-01T17:30:00Z', price: 350.25, seats: 5,
};

async function start() {
  service = createApp(options);
  server = service.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  base = 'http://127.0.0.1:' + address.port + '/api';
}

async function stop() {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  service.close();
}

async function request<T = unknown>(method: string, path: string, status: number, token?: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const response = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
  const data = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return data as T;
}

async function register(email: string) {
  return (await request<SessionResponse>('POST', '/auth/register', 201, undefined, {
    name: 'Test Buyer', email, password: 'buyer-password', role: 'admin',
  })).token;
}

async function create(code: string, changes: Partial<typeof event> = {}) {
  return request<EventResponse>('POST', '/events', 201, admin, { ...event, code, ...changes });
}

before(async () => {
  await start();
  admin = (await request<SessionResponse>('POST', '/auth/login', 200, undefined, {
    email: options.adminEmail, password: options.adminPassword,
  })).token;
  buyer = await register('buyer@example.test');
  other = await register('other@example.test');
});
after(async () => {
  if (server?.listening) await stop();
  rmSync(folder, { recursive: true, force: true });
});

test('authentication rejects bad tokens, duplicate emails and incorrect passwords', async () => {
  await request('GET', '/events', 401);
  await request('GET', '/events', 401, 'invalid');
  await request<SessionResponse>('POST', '/auth/register', 409, undefined, {
    name: 'Other Buyer', email: 'BUYER@example.test', password: 'buyer-password',
  });
  await request<SessionResponse>('POST', '/auth/login', 401, undefined, {
    email: 'buyer@example.test', password: 'wrong-password',
  });
  await request<SessionResponse>('POST', '/auth/register', 400, undefined, {});
  await request('POST', '/events', 403, buyer, event);
});

test('admin manages events and unique codes, including updates', async () => {
  const first = await create('ADMIN');
  const second = await create('ADMIN2');
  await request('POST', '/events', 409, admin, { ...event, code: 'admin' });
  await request('PUT', '/events/' + second.id, 409, admin, { ...event, code: first.code });
  await request('PUT', '/events/' + second.id, 403, buyer, event);
  await request('POST', '/events/' + second.id + '/add-seats', 403, buyer, { seats: 5 });
  await request('POST', '/events/' + second.id + '/add-seats', 400, admin, { seats: -1 });
  const added = await request<EventResponse>('POST', '/events/' + second.id + '/add-seats', 200, admin, { seats: 5 });
  assert.equal(added.seats, 10);
  const updated = await request<EventResponse>('PUT', '/events/' + second.id, 200, admin, { ...event, code: 'UPDATED' });
  assert.equal(updated.code, 'UPDATED');
  await request('DELETE', '/events/' + second.id, 403, buyer);
  await request('DELETE', '/events/' + second.id, 200, admin);
  await request('DELETE', '/events/' + second.id, 404, admin);
  await request('POST', '/events', 400, admin, { ...event, code: 'BAD', startsAt: '2027-02-30T00:00:00Z' });
});

test('upcoming list and combined search honor all filters and inclusive price bounds', async () => {
  const matching = await create('SEARCH', { name: 'Indie Live', venue: 'Main Hall' });
  const past = await create('PAST', { startsAt: '2026-12-01T10:00:00Z' });
  const list = await request<EventResponse[]>('GET', '/events', 200, buyer);
  assert.ok(list.some(item => item.id === matching.id));
  assert.ok(!list.some(item => item.id === past.id));
  const results = await request<EventResponse[]>('GET', '/events/search?name=indie&venue=hall&category=concert&from=2027-02-01&to=2027-02-01&minPrice=350.25&maxPrice=350.25', 200, buyer);
  assert.deepEqual(results.map(item => item.id), [matching.id]);
  await request<EventResponse[]>('GET', '/events/search?minPrice=400&maxPrice=300', 400, buyer);
  await request<EventResponse[]>('GET', '/events/search?from=bad', 400, buyer);
});

test('booking validates quantities, preserves historical price and isolates ownership', async () => {
  const target = await create('BOOK');
  for (const tickets of [0, -1, 1.5, '2', 6]) {
    await request('POST', '/events/' + target.id + '/book', tickets === 6 ? 409 : 400, buyer, { tickets });
  }
  const booking = await request<BookingResponse>('POST', '/events/' + target.id + '/book', 201, buyer, { tickets: 2 });
  assert.equal(booking.totalPrice, 700.5);
  assert.equal(booking.tickets, 2);
  assert.equal(booking.status, 'confirmed');
  assert.equal(booking.eventId, target.id);
  assert.equal(booking.bookedAt, new Date(clock).toISOString());
  let list = await request<EventResponse[]>('GET', '/events/search?name=Jazz', 200, buyer);
  assert.equal(list.find(item => item.id === target.id)?.seats, 3);
  await request('PUT', '/events/' + target.id, 200, admin, { ...event, code: 'BOOK', seats: 3, price: 800 });
  assert.deepEqual(await request<BookingResponse[]>('GET', '/bookings/me', 200, other), []);
  assert.equal((await request<BookingResponse[]>('GET', '/bookings/me', 200, buyer))[0].totalPrice, 700.5);
  await request('POST', '/bookings/' + booking.id + '/cancel', 403, other);
  await request('POST', '/bookings/' + booking.id + '/cancel', 403, admin);
  const cancelled = await request<BookingResponse>('POST', '/bookings/' + booking.id + '/cancel', 200, buyer);
  assert.equal(cancelled.status, 'cancelled');
  await request('POST', '/bookings/' + booking.id + '/cancel', 409, buyer);
  list = await request<EventResponse[]>('GET', '/events', 200, buyer);
  assert.equal(list.find(item => item.id === target.id)?.seats, 5);
  await request('DELETE', '/events/' + target.id, 200, admin);
  assert.ok((await request<BookingResponse[]>('GET', '/bookings/me', 200, buyer)).some(item => item.id === booking.id));
});

test('booking and cancellation are blocked once the event starts', async () => {
  const past = await create('TIME', { startsAt: '2027-01-01T00:00:01Z' });
  const booking = await request<BookingResponse>('POST', '/events/' + past.id + '/book', 201, buyer, { tickets: 1 });
  await request('DELETE', '/events/' + past.id, 409, admin);
  clock += 1000;
  try {
    await request('POST', '/events/' + past.id + '/book', 409, buyer, { tickets: 1 });
    await request('POST', '/bookings/' + booking.id + '/cancel', 409, buyer);
  } finally {
    clock -= 1000;
  }
});

test('simultaneous requests cannot oversell and bookings survive a restart', async () => {
  const target = await create('RACE', { seats: 1 });
  const responses = await Promise.all([buyer, other].map(token => fetch(base + '/events/' + target.id + '/book', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ tickets: 1 }),
  })));
  assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
  const winner = responses[0].status === 201 ? buyer : other;
  await Promise.all(responses.map(response => response.json()));
  await stop();
  await start();
  assert.ok((await request<BookingResponse[]>('GET', '/bookings/me', 200, winner)).some(item => item.eventId === target.id));
  assert.equal((await request<EventResponse[]>('GET', '/events', 200, winner)).find(item => item.id === target.id)?.seats, 0);
});

test('an admin edit with stale availability cannot undo a concurrent booking', async () => {
  const target = await create('STALE');
  await request('POST', '/events/' + target.id + '/book', 201, buyer, { tickets: 1 });
  await request('PUT', '/events/' + target.id, 409, admin, {
    ...event, code: target.code, expectedSeats: target.seats,
  });
  const updated = await request<EventResponse>('PUT', '/events/' + target.id, 200, admin, {
    ...event, code: target.code, name: 'Updated name', seats: 4, expectedSeats: 4,
  });
  assert.equal(updated.seats, 4);
});
