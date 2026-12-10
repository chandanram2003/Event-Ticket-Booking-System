import express from 'express';
import jwt from 'jsonwebtoken';
import { openDatabase, transaction } from './db.ts';
import { hashPassword, matchesPassword } from './security.ts';
import {
  HttpError, count, dateBound, emailAddress, eventInput, maxSeats, optionalPrice, passwordText, requiredText,
} from './validation.ts';

type Options = { path: string; secret: string; adminEmail?: string; adminPassword?: string; now?: () => number };

function eventJson(row) {
  return {
    id: row.id, code: row.code, name: row.name, venue: row.venue, category: row.category,
    startsAt: new Date(row.starts_at).toISOString(), price: row.price_cents / 100, seats: row.seats,
  };
}

function bookingJson(row) {
  return {
    id: row.id, eventId: row.event_id, userId: row.user_id, eventName: row.name,
    startsAt: new Date(row.starts_at).toISOString(), tickets: row.tickets,
    totalPrice: row.total_cents / 100, bookedAt: new Date(row.booked_at).toISOString(),
    status: row.status,
  };
}

export function createApp({ path, secret, adminEmail, adminPassword, now = Date.now }: Options) {
  if (secret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters.');
  const db = openDatabase(path);
  const app = express();
  const api = express.Router();
  app.disable('x-powered-by');
  app.use('/api', express.json({ limit: '16kb' }), api);

  if (adminEmail && adminPassword) {
    const email = emailAddress(adminEmail);
    const existing = db.prepare('SELECT role FROM users WHERE email = ?').get(email);
    if (existing && existing.role !== 'admin') throw new Error('Administrator email is already registered.');
    if (!existing) db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
      .run('Administrator', email, hashPassword(passwordText(adminPassword)), 'admin');
  }

  function session(user) {
    return {
      token: jwt.sign({}, secret, { subject: String(user.id), expiresIn: '8h', algorithm: 'HS256' }),
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    };
  }

  api.post('/auth/register', (req, res) => {
    const email = emailAddress(req.body?.email);
    const name = requiredText(req.body?.name, 'Name');
    const password = passwordText(req.body?.password);
    const created = db.prepare(`
      INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'user')
      ON CONFLICT(email) DO NOTHING RETURNING id, name, email, role
    `).get(name, email, hashPassword(password));
    if (!created) throw new HttpError(409, 'Email is already registered.');
    res.status(201).json(session(created));
  });

  const dummyHash = hashPassword('unused-lookup-password');
  api.post('/auth/login', (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(emailAddress(req.body?.email));
    const match = matchesPassword(passwordText(req.body?.password), user?.password_hash ?? dummyHash);
    if (!match || !user) throw new HttpError(401, 'Email or password is incorrect.');
    res.json(session(user));
  });

  api.use((req, res, next) => {
    const token = /^Bearer (\S+)$/i.exec(req.get('Authorization') ?? '')?.[1];
    if (!token) throw new HttpError(401, 'Sign in to continue.');
    let subject;
    try {
      subject = jwt.verify(token, secret, { algorithms: ['HS256'] }).sub;
    } catch {
      throw new HttpError(401, 'Session is invalid or expired. Sign in again.');
    }
    const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(Number(subject));
    if (!user) throw new HttpError(401, 'Sign in again.');
    res.locals.user = user;
    next();
  });

  function adminOnly(req, res, next) {
    if (res.locals.user.role !== 'admin') throw new HttpError(403, 'Administrator access is required.');
    next();
  }

  function findEvent(id: string) {
    const row = db.prepare('SELECT * FROM events WHERE id = ? AND deleted = 0').get(id);
    if (!row) throw new HttpError(404, 'Event was not found.');
    return row;
  }

  function assertUniqueCode(code: string, id = 0) {
    const duplicate = db.prepare('SELECT id FROM events WHERE code = ? AND id <> ?').get(code, id);
    if (duplicate) throw new HttpError(409, 'Event code is already in use.');
  }

  const bookingDetails = `
    SELECT b.*, e.name, e.starts_at FROM bookings b JOIN events e ON e.id = b.event_id
  `;

  const bookingById = db.prepare(bookingDetails + ' WHERE b.id = ?');
  const bookingsByUser = db.prepare(bookingDetails + ' WHERE b.user_id = ? ORDER BY b.id DESC');

  api.get('/events', (_req, res) => {
    const rows = db.prepare('SELECT * FROM events WHERE deleted = 0 AND starts_at > ? ORDER BY starts_at, id').all(now());
    res.json(rows.map(eventJson));
  });

  api.get('/events/search', (req, res) => {
    const from = dateBound(req.query.from, false);
    const to = dateBound(req.query.to, true);
    const min = optionalPrice(req.query.minPrice, 0);
    const max = optionalPrice(req.query.maxPrice, 100_000_000);
    if (from > to || min > max) throw new HttpError(400, 'Range start must be at or below range end.');
    const textFilter = (key: string) => req.query[key] === undefined ? '' :
      requiredText(req.query[key], key).toLowerCase();
    const rows = db.prepare(`
      SELECT * FROM events WHERE deleted = 0 AND starts_at > ?
        AND starts_at BETWEEN ? AND ? AND price_cents BETWEEN ? AND ?
        AND instr(lower(name), ?) > 0 AND instr(lower(venue), ?) > 0 AND instr(lower(category), ?) > 0
      ORDER BY starts_at, id
    `).all(now(), from, to, min, max, textFilter('name'), textFilter('venue'), textFilter('category'));
    res.json(rows.map(eventJson));
  });

  api.post('/events', adminOnly, (req, res) => {
    const values = eventInput(req.body ?? {});
    const row = transaction(db, () => {
      assertUniqueCode(values[0]);
      return db.prepare(`
        INSERT INTO events (code, name, venue, category, starts_at, price_cents, seats)
        VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *
      `).get(...values);
    });
    res.status(201).json(eventJson(row));
  });

  api.put('/events/:id', adminOnly, (req, res) => {
    const values = eventInput(req.body ?? {});
    const expected = req.body?.expectedSeats;
    const updated = transaction(db, () => {
      const event = findEvent(req.params.id);
      if (expected !== undefined && count(expected, 'Previously available seats', 0) !== event.seats) {
        throw new HttpError(409, 'Availability changed. Close this form and refresh the event before editing.');
      }
      assertUniqueCode(values[0], event.id);
      const active = reservedSeats(event.id);
      if (values[6] + active > maxSeats) throw new HttpError(400, 'Event capacity exceeds the seat limit.');
      return db.prepare(`
        UPDATE events SET code = ?, name = ?, venue = ?, category = ?, starts_at = ?, price_cents = ?, seats = ?
        WHERE id = ? RETURNING *
      `).get(...values, event.id);
    });
    res.json(eventJson(updated));
  });

  function reservedSeats(id: number) {
    return db.prepare("SELECT coalesce(sum(tickets), 0) AS total FROM bookings WHERE event_id = ? AND status = 'confirmed'")
      .get(id).total;
  }

  api.delete('/events/:id', adminOnly, (req, res) => {
    transaction(db, () => {
      const event = findEvent(req.params.id);
      if (reservedSeats(event.id) && event.starts_at > now()) {
        throw new HttpError(409, 'An upcoming event with confirmed bookings cannot be deleted.');
      }
      db.prepare('UPDATE events SET deleted = 1 WHERE id = ?').run(event.id);
    });
    res.json({ message: 'Event deleted.' });
  });

  api.post('/events/:id/add-seats', adminOnly, (req, res) => {
    const seats = count(req.body?.seats, 'Seats to add');
    const updated = transaction(db, () => {
      const event = findEvent(req.params.id);
      if (event.seats + reservedSeats(event.id) + seats > maxSeats) {
        throw new HttpError(400, 'Event capacity exceeds the seat limit.');
      }
      return db.prepare('UPDATE events SET seats = seats + ? WHERE id = ? RETURNING *').get(seats, event.id);
    });
    res.json(eventJson(updated));
  });

  api.post('/events/:id/book', (req, res) => {
    const tickets = count(req.body?.tickets, 'Ticket count');
    const booking = transaction(db, () => {
      const event = findEvent(req.params.id);
      const bookedAt = now();
      if (event.starts_at <= bookedAt) throw new HttpError(409, 'This event has already started.');
      if (event.seats < tickets) throw new HttpError(409, 'There are not enough seats available.');
      db.prepare('UPDATE events SET seats = seats - ? WHERE id = ?').run(tickets, event.id);
      const inserted = db.prepare(`
        INSERT INTO bookings (user_id, event_id, tickets, total_cents, booked_at)
        VALUES (?, ?, ?, ?, ?) RETURNING id
      `).get(res.locals.user.id, event.id, tickets, tickets * event.price_cents, bookedAt);
      return bookingById.get(inserted.id);
    });
    res.status(201).json(bookingJson(booking));
  });

  api.get('/bookings/me', (_req, res) => {
    res.json(bookingsByUser.all(res.locals.user.id).map(bookingJson));
  });

  api.post('/bookings/:id/cancel', (req, res) => {
    const cancelled = transaction(db, () => {
      const booking = bookingById.get(req.params.id);
      if (!booking) throw new HttpError(404, 'Booking was not found.');
      if (booking.user_id !== res.locals.user.id) throw new HttpError(403, 'Only the booking owner can cancel it.');
      if (booking.status === 'cancelled') throw new HttpError(409, 'This booking is already cancelled.');
      if (booking.starts_at <= now()) throw new HttpError(409, 'This event has already started.');
      db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(booking.id);
      db.prepare('UPDATE events SET seats = seats + ? WHERE id = ?').run(booking.tickets, booking.event_id);
      return bookingJson({ ...booking, status: 'cancelled' });
    });
    res.json(cancelled);
  });

  api.use((_req, _res, next) => next(new HttpError(404, 'API route was not found.')));
  app.use((error, _req, res, _next) => {
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Send a valid JSON body.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
    console.error(error);
    res.status(500).json({ error: 'The server could not complete the request.' });
  });
  return { app, close: () => db.close() };
}
