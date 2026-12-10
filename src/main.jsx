import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api.js';
import './style.css';

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const eventTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const filtersList = [
  ['name', 'Event name', 'search', 'e.g. Jazz'],
  ['venue', 'Venue', 'search', 'e.g. Main Hall'],
  ['category', 'Category', 'search', 'e.g. Concert'],
  ['from', 'From date', 'date'], ['to', 'To date', 'date'],
  ['minPrice', 'Min price', 'number'], ['maxPrice', 'Max price', 'number'],
];

function getSession() {
  try {
    return JSON.parse(sessionStorage.getItem('gather-session')) || null;
  } catch {
    return null;
  }
}

function Auth({ onAuth }) {
  const [registering, setRegistering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const body = Object.fromEntries(new FormData(event.currentTarget));
    try {
      onAuth(await api(registering ? '/auth/register' : '/auth/login', { method: 'POST', body }));
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  return <main className="shell auth-layout">
    <div className="hero"><p className="eyebrow">Your next night out</p><h1>Find your<br />next event.</h1></div>
    <section className="panel auth-panel">
      <h2>{registering ? 'Create an account' : 'Sign in'}</h2>
      <form key={String(registering)} className="form-stack" onSubmit={submit}>
        {registering && <label>Name<input name="name" autoComplete="name" required maxLength="120" /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'} minLength="8" maxLength="128" required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{registering ? 'Create account' : 'Sign in'}</button>
      </form>
      <button className="text-button" disabled={busy} onClick={() => { setRegistering(!registering); setError(''); }}>
        {registering ? 'Already have an account? Sign in' : 'New here? Create an account'}
      </button>
    </section>
  </main>;
}

function FilterForm({ onFilter }) {
  const form = useRef(null);
  function apply(event) {
    event.preventDefault();
    const entries = [...new FormData(event.currentTarget)].map(([name, value]) => [name, value.trim()])
      .filter(([, value]) => value)
      .map(([name, value]) => {
        if (name === 'from') return [name, new Date(value + 'T00:00:00').toISOString()];
        if (name === 'to') return [name, new Date(value + 'T23:59:59.999').toISOString()];
        return [name, value];
      });
    onFilter(new URLSearchParams(entries).toString());
  }
  return <form ref={form} className="panel filters" onSubmit={apply}>
    <div className="filter-grid">
      {filtersList.map(([name, label, type, placeholder]) =>
        <label key={name}>{label}<input name={name} type={type} placeholder={placeholder}
          min={type === 'number' ? 0 : undefined} step={type === 'number' ? '0.01' : undefined} /></label>)}
    </div>
    <div className="flex flex-wrap gap-2">
      <button className="primary">Search events</button>
      <button type="button" className="secondary" onClick={() => { form.current.reset(); onFilter(''); }}>Clear filters</button>
    </div>
  </form>;
}

function EventCard({ event, now, admin, onAction }) {
  const started = Date.parse(event.startsAt) <= now;
  const unavailable = started || event.seats === 0;
  return <article className="panel event-card">
    <div className="ticket-top">
      <span className="pill">{event.category}</span>
      <span className="event-code">{event.code}</span>
    </div>
    <div className="event-main">
      <h3>{event.name}</h3>
      <p>{event.venue}</p>
      <p>{eventTime.format(new Date(event.startsAt))}</p>
    </div>
    <div className="event-footer">
      <div><strong>{money.format(event.price)}</strong><span>{event.seats ? event.seats + ' seats available' : 'Sold out'}</span></div>
      <button className="primary" disabled={unavailable} onClick={() => onAction('book', event)}>
        {started ? 'Started' : event.seats ? 'Book' : 'Sold out'}
      </button>
    </div>
    {admin && <div className="admin-buttons flex flex-wrap gap-2">
      <button className="secondary" onClick={() => onAction('edit', event)}>Edit</button>
      <button className="secondary" onClick={() => onAction('seats', event)}>Add seats</button>
      <button className="danger" onClick={() => onAction('delete', event)}>Delete</button>
    </div>}
  </article>;
}

function Bookings({ bookings, now, onCancel }) {
  if (!bookings.length) return <p className="panel empty">You have no bookings yet.</p>;
  return <div className="grid gap-3">{bookings.map(booking => {
    const canCancel = booking.status === 'confirmed' && Date.parse(booking.startsAt) > now;
    return <article className="panel booking" key={booking.id}>
      <div>
        <span className={'pill ' + booking.status}>{booking.status}</span>
        <h3>{booking.eventName}</h3>
        <p>{eventTime.format(new Date(booking.startsAt))}</p>
        <p>Booked {eventTime.format(new Date(booking.bookedAt))} · #{booking.id}</p>
      </div>
      <div className="booking-total">
        <strong>{money.format(booking.totalPrice)}</strong>
        <p>{booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'}</p>
        {canCancel && <button className="danger" onClick={() => onCancel(booking)}>Cancel booking</button>}
      </div>
    </article>;
  })}</div>;
}

const actionTitles = {
  create: 'Create event', edit: 'Edit event', seats: 'Add seats',
  book: 'Book tickets', delete: 'Delete event', cancel: 'Cancel booking',
};

function localDateTime(dateString) {
  if (!dateString) return '';
  const date = new Date(dateString);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

function EventFields({ event }) {
  return <>
    <label>Event code<input name="code" required maxLength="30" defaultValue={event.code} /></label>
    <label>Event name<input name="name" required maxLength="120" defaultValue={event.name} /></label>
    <label>Venue<input name="venue" required maxLength="120" defaultValue={event.venue} /></label>
    <label>Category<input name="category" required maxLength="60" defaultValue={event.category} /></label>
    <label>Date and time (local time)<input name="startsAt" type="datetime-local" step="1" required defaultValue={localDateTime(event.startsAt)} /></label>
    <label>Ticket price (₹)<input name="price" type="number" required step="0.01" min="0" max="1000000" defaultValue={event.price} /></label>
    <label>Available seats<input name="seats" type="number" required min="0" max="1000000" defaultValue={event.seats} /></label>
  </>;
}

function ActionDialog({ action, onClose, onSubmit }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [quantity, setQuantity] = useState('1');
  const { kind, item } = action;
  const eventForm = kind === 'create' || kind === 'edit';

  useEffect(() => { dialog.current.showModal(); }, []);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await onSubmit(kind, item, values);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="action-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <h2 id="action-title">{actionTitles[kind]}</h2>
    {!eventForm && <p className="dialog-intro">{item.name ?? item.eventName}</p>}
    <form className="form-stack" onSubmit={submit}>
      {eventForm && <EventFields event={item} />}
      {kind === 'seats' && <label>Seats to add<input name="seats" type="number" min="1" max="1000000" required /></label>}
      {kind === 'book' && <>
        <label>Number of tickets<input name="tickets" type="number" min="1" max={item.seats} required
          value={quantity} onChange={event => setQuantity(event.target.value)} /></label>
        <p>Total <strong>{money.format(item.price * Number(quantity))}</strong></p>
      </>}
      {kind === 'cancel' && <p>Cancel this reservation and release its tickets?</p>}
      {kind === 'delete' && <p>Remove this event from the event listing?</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : actionTitles[kind]}</button>
        <button type="button" className="secondary" disabled={busy} onClick={onClose}>Go back</button>
      </div>
    </form>
  </dialog>;
}

function Dashboard({ session, onLogout }) {
  const [page, setPage] = useState('events');
  const [filter, setFilter] = useState('');
  const [records, setRecords] = useState([]);
  const [revision, setRevision] = useState(0);
  const [action, setAction] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const admin = session.user.role === 'admin';
  const isEvents = page === 'events';

  useEffect(() => {
    const refresh = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(refresh);
  }, []);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    const path = isEvents ? (filter ? '/events/search?' + filter : '/events') : '/bookings/me';
    api(path, { token: session.token })
      .then(result => { if (current) setRecords(result); })
      .catch(cause => {
        if (!current) return;
        if (cause.status === 401) onLogout();
        else setError(cause.message);
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [isEvents, filter, revision, session.token, onLogout]);

  async function save(kind, item, fields) {
    const path = '/events/' + item.id;
    let url = path;
    let method = 'POST';
    let body;
    if (kind === 'create' || kind === 'edit') {
      url = kind === 'create' ? '/events' : path;
      method = kind === 'create' ? 'POST' : 'PUT';
      body = {
        ...fields, startsAt: new Date(fields.startsAt).toISOString(), price: Number(fields.price),
        seats: Number(fields.seats),
      };
      if (kind === 'edit') body.expectedSeats = item.seats;
    } else if (kind === 'book') {
      url += '/book';
      body = { tickets: Number(fields.tickets) };
    } else if (kind === 'seats') {
      url += '/add-seats';
      body = { seats: Number(fields.seats) };
    } else if (kind === 'cancel') {
      url = '/bookings/' + item.id + '/cancel';
    } else {
      method = 'DELETE';
    }

    try {
      await api(url, { token: session.token, method, body });
    } catch (cause) {
      if (cause.status === 401) onLogout();
      if (cause.status === 409) setRevision(value => value + 1);
      throw cause;
    }
    const notices = {
      book: 'Tickets booked. Find them in My bookings.', cancel: 'Booking cancelled. Tickets were released.',
      seats: 'Seats added.', create: 'Event created.', edit: 'Event updated.', delete: 'Event deleted.',
    };
    setAction(null);
    setNotice(notices[kind]);
    setRevision(value => value + 1);
  }

  function navigate(nextPage) {
    if (nextPage === page) return;
    setLoading(true);
    setNotice('');
    setPage(nextPage);
  }

  function open(kind, item = {}) {
    setNotice('');
    setAction({ kind, item });
  }

  return <>
    <header><div className="shell header-row">
      <span className="brand">gather<span>.</span></span>
      <nav aria-label="Account">
        <button className="nav-button" aria-current={isEvents ? 'page' : undefined} onClick={() => navigate('events')}>Events</button>
        <button className="nav-button" aria-current={!isEvents ? 'page' : undefined} onClick={() => navigate('bookings')}>My bookings</button>
        <button className="secondary" onClick={onLogout}>Sign out</button>
      </nav>
    </div></header>
    <main className="shell dashboard">
      <section className="hero">
        <p className="eyebrow">{admin ? 'Administrator' : 'Event tickets'}</p>
        <h1>{isEvents ? 'Upcoming events' : 'My bookings'}</h1>
        {isEvents && admin && <button className="primary" onClick={() => open('create')}>Create event</button>}
      </section>
      {isEvents && <FilterForm onFilter={setFilter} />}
      {notice && <p className="success" role="status">{notice}</p>}
      {loading ? <p className="panel empty" role="status">Loading…</p>
        : error ? <p className="error" role="alert">{error}</p>
        : isEvents ? (
          records.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {records.map(event => <EventCard key={event.id} event={event} now={now} admin={admin} onAction={open} />)}
          </div> : <p className="panel empty">No upcoming events match your search.</p>
        ) : <Bookings bookings={records} now={now} onCancel={booking => open('cancel', booking)} />}
      {action && <ActionDialog action={action} onClose={() => setAction(null)} onSubmit={save} />}
    </main>
  </>;
}

function App() {
  const [session, setSession] = useState(getSession);
  const onLogout = React.useCallback(() => {
    sessionStorage.removeItem('gather-session');
    setSession(null);
  }, []);
  if (!session) return <>
    <header><div className="shell header-row"><span className="brand">gather<span>.</span></span></div></header>
    <Auth onAuth={next => {
      sessionStorage.setItem('gather-session', JSON.stringify(next));
      setSession(next);
    }} />
  </>;
  return <Dashboard session={session} onLogout={onLogout} />;
}

createRoot(document.querySelector('#root')).render(<App />);
