import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { pool } from './config/db.ts';
import { sessionMiddleware } from './config/session.ts';
import { errorHandler, notFound } from './middlewares/errorHandler.ts';
import authRoutes from './routes/auth.routes.ts';
import invitationRoutes from './routes/invitation.routes.ts';
import placeRoutes from './routes/place.routes.ts';
import tripRoutes from './routes/trip.routes.ts';

const app = express();
const trustProxy = process.env.TRUST_PROXY?.trim();

if (trustProxy) {
  const proxyHops = Number(trustProxy);

  if (!Number.isSafeInteger(proxyHops) || proxyHops < 0) {
    throw new Error('TRUST_PROXY must be a non-negative integer');
  }

  app.set('trust proxy', proxyHops);
}

const dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.join(dirname, '..', '..', 'frontend');
const leafletDir = path.join(
  dirname,
  '..',
  '..',
  'node_modules',
  'leaflet',
  'dist',
);

app.use(
  helmet({
    // OSM requires a Referer; this sends only the origin to other sites, never the path or query.
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'https://tile.openstreetmap.org'],
      },
    },
  }),
);
app.use(express.static(frontendDir));
app.use('/vendor/leaflet', express.static(leafletDir));
app.use(express.json({ limit: '10kb' }));
app.use(sessionMiddleware);

const pages: Record<string, string> = {
  '/login': 'login.html',
  '/register': 'register.html',
  '/trips': 'trips.html',
  '/create-trip': 'create-trip.html',
  '/trip': 'trip.html',
};

app.get(Object.keys(pages), (req, res, next) => {
  const page = pages[req.path];

  if (!page) {
    next();
    return;
  }

  res.sendFile(path.join(frontendDir, page));
});

app.get('/api/health', async (_req, res) => {
  await pool.query('SELECT 1');
  res.status(200).json({ status: 'ok' });
});

app.use('/api/auth', authRoutes);
app.use('/api/places', placeRoutes);
app.use('/api/invitations', invitationRoutes);
app.use('/api/trips', tripRoutes);
app.use(notFound);
app.use(errorHandler);

export default app;
