import express from 'express';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createApp } from './app.ts';

const {
  DATABASE_PATH = './data/tickets.sqlite', JWT_SECRET = '', ADMIN_EMAIL, ADMIN_PASSWORD,
  PORT = '3000', HOST = '127.0.0.1',
} = process.env;

if (Boolean(ADMIN_EMAIL) !== Boolean(ADMIN_PASSWORD)) {
  throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD together.');
}
mkdirSync(dirname(resolve(DATABASE_PATH)), { recursive: true });
const { app, close } = createApp({
  path: DATABASE_PATH, secret: JWT_SECRET, adminEmail: ADMIN_EMAIL, adminPassword: ADMIN_PASSWORD,
});
app.use(express.static(resolve('dist')));
const server = app.listen(Number(PORT), HOST, () => console.log('Ticket API listening on http://' + HOST + ':' + PORT));
function shutdown() {
  server.close(() => close());
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
