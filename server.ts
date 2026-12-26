import express from 'express';
import { createServer as createHttpServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import { gzip as gzipCb } from 'zlib';
import * as dotenv from 'dotenv';
import { createPool, waitForDatabase } from './src/db/index.ts';
import {
  optionalAuth,
  requireAuth,
  requireAdmin,
  requireVerifiedEmail,
  requireVip,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  apiCorsAndOriginGuard,
  createRateLimiter,
  isValidYmdDate,
  parsePagination,
  recordSecurityEvent,
  registerSecurityAuditWriter,
  securityHeadersMiddleware,
  sendSafeError,
} from './src/middleware/security.ts';
import {
  assignUserRoleByAdmin,
  claimFirstAdmin,
  countAdmins,
  createAuditLog,
  createManualPaymentRequest,
  getAdminOverview,
  getPaymentProofImage,
  getUserPayments,
  listAdminPayments,
  listAdminUsers,
  listAuditLogs,
  reviewPaymentByAdmin,
  updateOwnProfile,
} from './src/db/users.ts';
import {
  FINISHED_MATCH_RETENTION_DAYS,
  getCompetitionsList,
  getDataSyncStatus,
  getMatchesList,
  getStandingsGrouped,
  purgeExpiredFinishedMatches,
} from './src/db/football.ts';
import {
  getLivePulseStatus,
  runFootballSync,
  runLiveScoreboardSync,
} from './src/services/footballSync.ts';
import {
  fetchEspnLeagueLeaders,
  fetchOpenMeteoVenueWeather,
  getOpenDataHubSnapshot,
  searchOpenClubProfile,
} from './src/services/openDataProviders.ts';
import { getAiOverviewData, runKovixAiEngine } from './src/services/kovixAiEngine.ts';
import {
  adminManageSubscription,
  adminUpdatePrediction,
  generatePredictionsAndCoupons,
  getAdminAllPredictions,
  getCouponsByTier,
  getPlatformSettings,
  getPublicPredictionsHistory,
  getPublishedPredictionsByTier,
  listAdminSubscriptions,
  updatePlatformSettings,
} from './src/services/predictionsService.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security response headers (CSP, HSTS on HTTPS, clickjacking protection, COOP/CORP, nosniff)
app.use(securityHeadersMiddleware);
app.use('/api', apiCorsAndOriginGuard);

// Register PostgreSQL audit writer for security events & anomaly alerts
registerSecurityAuditWriter(createAuditLog);

// Route-scoped higher limit strictly for MTN MoMo screenshot proofs (up to 3 compressed images)
app.use('/api/subscriptions/payment-request', express.json({ limit: '4mb' }));
app.use(express.json({ limit: '1mb' }));
app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Corps JSON invalide.' });
    return;
  }
  next(err);
});

const gzipAsync = promisify(gzipCb);

// Lightweight API-only gzip compression to speed up mobile match & AI payloads without touching Vite HMR streams
app.use('/api', (req, res, next) => {
  const accept = req.headers['accept-encoding'];
  if (typeof accept !== 'string' || !accept.includes('gzip')) {
    next();
    return;
  }

  const origJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.headersSent) {
      return origJson(body);
    }
    const serialized = JSON.stringify(body);
    if (!serialized || serialized.length < 1024) {
      return origJson(body);
    }
    const rawBuf = Buffer.from(serialized, 'utf8');
    gzipAsync(rawBuf)
      .then((compressed) => {
        if (res.headersSent) return;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(compressed.length));
        res.send(compressed);
      })
      .catch(() => {
        if (!res.headersSent) {
          origJson(body);
        }
      });
    return res;
  }) as typeof res.json;

  next();
});

// Tiered rate limiters (bounded in-memory store; Redis adapter interface ready for multi-instance)
const publicApiLimiter = createRateLimiter({ name: 'public_api', maxRequests: 120, windowMs: 60_000 });
const authApiLimiter = createRateLimiter({ name: 'auth_api', maxRequests: 90, windowMs: 60_000, keyByUser: true });
const adminApiLimiter = createRateLimiter({ name: 'admin_api', maxRequests: 60, windowMs: 60_000, keyByUser: true });
const rateLimitSensitive = (maxRequests: number, windowMs: number, name = 'sensitive') =>
  createRateLimiter({ name, maxRequests, windowMs, keyByUser: true });

app.use('/api/football', publicApiLimiter);
app.use('/api/settings', publicApiLimiter);

// Real health check verifying PostgreSQL availability without exposing internal details
app.get('/api/health', async (_req, res) => {
  try {
    await Promise.race([
      createPool().query('SELECT 1'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DB timeout')), 4000)),
    ]);
    res.json({ status: 'ok', service: 'KOVIX07', database: 'connected' });
  } catch (err) {
    console.error('Health check database ping failed:', err);
    res.status(503).json({ status: 'degraded', service: 'KOVIX07', database: 'unavailable' });
  }
});

// Current authenticated user session & PostgreSQL profile
app.get('/api/auth/me', requireAuth, authApiLimiter, async (req: AuthRequest, res) => {
  try {
    const adminTotal = await countAdmins();
    const envEmail = process.env['ADMIN_BOOTSTRAP_EMAIL']?.trim().toLowerCase() ?? '';
    const envSecret = process.env['ADMIN_BOOTSTRAP_SECRET']?.trim() ?? '';
    const bootstrapConfigured = Boolean(envEmail && envSecret.length >= 12);
    const callerEmail = (req.user?.email ?? '').trim().toLowerCase();
    const isBootstrapCandidate =
      adminTotal === 0 &&
      bootstrapConfigured &&
      req.user?.email_verified === true &&
      callerEmail === envEmail;
    res.json({
      profile: req.account!.profile,
      roles: req.account!.roles,
      isAdmin: req.account!.isAdmin,
      isVip: req.account!.isVip,
      emailVerified: Boolean(req.user?.email_verified),
      activeSubscription: req.account!.activeSubscription,
      canClaimFirstAdmin: isBootstrapCandidate,
    });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger votre session.');
  }
});

// Secure one-time bootstrap for initial administrator (mandatory env email + secret + verified email + advisory lock)
app.post(
  '/api/auth/bootstrap-admin',
  rateLimitSensitive(5, 15 * 60_000, 'bootstrap_admin_ip'),
  requireAuth,
  rateLimitSensitive(5, 15 * 60_000, 'bootstrap_admin_user'),
  requireVerifiedEmail,
  async (req: AuthRequest, res) => {
    try {
      const secret = typeof req.body?.secret === 'string' ? req.body.secret : undefined;
      const result = await claimFirstAdmin(
        req.account!.profile.id,
        req.user?.email ?? '',
        Boolean(req.user?.email_verified),
        secret,
        req.ip ?? ''
      );
      if (!result.ok) {
        recordSecurityEvent({
          type: 'ACCESS_DENIED_BOOTSTRAP',
          ip: req.ip ?? 'unknown',
          path: '/api/auth/bootstrap-admin',
          actorUserId: req.account!.profile.id,
          actorEmail: req.account!.profile.email,
          details: { status: result.status },
          alertThreshold: 3,
          persistAudit: true,
        });
      }
      res.status(result.status).json({ message: result.message, ok: result.ok });
    } catch (error: unknown) {
      sendSafeError(res, error, 'Impossible d’initialiser le rôle administrateur.');
    }
  }
);

// Update own profile (explicitly rejects & logs privilege escalation fields)
app.patch(
  '/api/profile',
  rateLimitSensitive(20, 60_000, 'profile_update'),
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const forbiddenKeys = [
        'role',
        'roles',
        'isAdmin',
        'isVip',
        'isActive',
        'subscriptionStatus',
        'planCode',
        'expiresAt',
        'uid',
        'email',
      ];
      if (req.body && typeof req.body === 'object' && forbiddenKeys.some((k) => k in req.body)) {
        recordSecurityEvent({
          type: 'PRIVILEGE_ESCALATION_ATTEMPT',
          ip: req.ip ?? 'unknown',
          path: '/api/profile',
          actorUserId: req.account!.profile.id,
          actorEmail: req.account!.profile.email,
          details: { keys: forbiddenKeys.filter((k) => k in req.body) },
          alertThreshold: 2,
          persistAudit: true,
        });
        res.status(403).json({
          error: 'Modification directe des rôles, du statut ou des abonnements strictement interdite.',
        });
        return;
      }

      const updated = await updateOwnProfile(req.account!.profile.id, {
        fullName: req.body?.fullName,
        phone: req.body?.phone,
        country: req.body?.country,
      });
      res.json({ profile: updated });
    } catch (error: unknown) {
      sendSafeError(res, error, 'Impossible de mettre à jour votre profil.');
    }
  }
);

// Authenticated user's own payment requests (isolated by userId + SQL pagination)
app.get('/api/profile/payments', requireAuth, authApiLimiter, async (req: AuthRequest, res) => {
  try {
    const { limit, offset } = parsePagination(req.query, 50, 100);
    const rows = await getUserPayments(req.account!.profile.id, limit, offset);
    res.json({ payments: rows, pagination: { limit, offset } });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger vos paiements.');
  }
});

// Authenticated private access to MTN MoMo proof screenshots (owner or admin only, hardened headers)
app.get('/api/payments/:id/proof/:index', requireAuth, authApiLimiter, async (req: AuthRequest, res) => {
  try {
    const paymentId = Number(req.params.id);
    const imageIndex = Number(req.params.index);
    if (!Number.isInteger(paymentId) || paymentId <= 0 || !Number.isInteger(imageIndex) || imageIndex < 0 || imageIndex > 10) {
      res.status(400).json({ error: 'Paramètres de preuve invalides.' });
      return;
    }

    const proof = await getPaymentProofImage(
      paymentId,
      imageIndex,
      req.account!.profile.id,
      req.account!.isAdmin
    );
    if (!proof) {
      res.status(404).json({ error: 'Capture introuvable.' });
      return;
    }

    const safeFileName = proof.name.replace(/[^\w.\-]/g, '_').slice(0, 64) || 'preuve';
    res.setHeader('Content-Type', proof.mime);
    res.setHeader('Content-Disposition', `inline; filename="${safeFileName}"`);
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:;");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.send(proof.buffer);
  } catch (error: unknown) {
    if (error instanceof Error && error.message === 'FORBIDDEN') {
      recordSecurityEvent({
        type: 'ACCESS_DENIED_PROOF',
        ip: req.ip ?? 'unknown',
        path: `/api/payments/${req.params.id}/proof/${req.params.index}`,
        actorUserId: req.account!.profile.id,
        actorEmail: req.account!.profile.email,
        alertThreshold: 2,
        persistAudit: true,
      });
      res.status(403).json({ error: 'Accès refusé à cette preuve de paiement.' });
      return;
    }
    sendSafeError(res, error, 'Erreur lors du chargement de la capture.');
  }
});

// Submit manual MTN Mobile Money Benin payment with plan selection & proof screenshots (always stays 'pending')
app.post(
  '/api/subscriptions/payment-request',
  rateLimitSensitive(6, 5 * 60_000, 'payment_submit'),
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const planCode = typeof req.body?.planCode === 'string' ? req.body.planCode.trim() : 'monthly';
      const senderPhone = typeof req.body?.senderPhone === 'string' ? req.body.senderPhone.trim() : '';
      const reference = typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
      const proofNote = typeof req.body?.proofNote === 'string' ? req.body.proofNote.trim() : '';
      const proofImages = req.body?.proofImages;

      if (!['monthly', 'yearly', 'lifetime'].includes(planCode)) {
        res.status(400).json({ error: 'Catégorie d’abonnement invalide.' });
        return;
      }
      if (senderPhone.length < 6 || reference.length < 4) {
        res.status(400).json({ error: 'Numéro de téléphone et référence de transaction requis.' });
        return;
      }

      const created = await createManualPaymentRequest(
        req.account!.profile.id,
        req.account!.profile.email,
        { planCode, senderPhone, reference, proofNote, proofImages },
        req.ip ?? ''
      );
      res.status(201).json({ payment: created });
    } catch (error: unknown) {
      sendSafeError(res, error, 'Impossible d’enregistrer la demande de paiement.', 400);
    }
  }
);

// Server-side VIP protection verification route
app.get('/api/vip/access', requireAuth, authApiLimiter, requireVip, (_req: AuthRequest, res) => {
  res.json({ vipAccess: true, message: 'Accès VIP vérifié côté serveur.' });
});

// Admin Routes (protected by requireAuth + requireAdmin + adminApiLimiter)
app.use('/api/admin', requireAuth, requireAdmin, adminApiLimiter);

app.get('/api/admin/overview', async (_req: AuthRequest, res) => {
  try {
    const overview = await getAdminOverview();
    res.json({ overview });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger le tableau de bord.');
  }
});

app.get('/api/admin/users', async (req: AuthRequest, res) => {
  try {
    const { limit, offset } = parsePagination(req.query, 100, 100);
    const result = await listAdminUsers(limit, offset);
    res.json({
      users: result.users,
      pagination: { total: result.total, limit: result.limit, offset: result.offset },
    });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger la liste des utilisateurs.');
  }
});

app.post('/api/admin/users/:id/role', rateLimitSensitive(20, 60_000, 'admin_role'), async (req: AuthRequest, res) => {
  try {
    const targetId = Number(req.params.id);
    const role = req.body?.role;
    const action = req.body?.action;
    if (!Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
      return;
    }
    if (!['user', 'admin', 'analyst', 'moderator'].includes(role)) {
      res.status(400).json({ error: 'Rôle invalide.' });
      return;
    }
    if (action !== 'grant' && action !== 'revoke') {
      res.status(400).json({ error: 'Action de rôle invalide.' });
      return;
    }

    await assignUserRoleByAdmin(
      req.account!.profile.id,
      req.account!.profile.email,
      targetId,
      role,
      action,
      req.ip ?? ''
    );
    res.json({ ok: true });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de modifier le rôle utilisateur.', 400);
  }
});

app.get('/api/admin/payments', async (req: AuthRequest, res) => {
  try {
    const { limit, offset } = parsePagination(req.query, 100, 100);
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
    const status =
      rawStatus === 'pending' || rawStatus === 'approved' || rawStatus === 'rejected'
        ? rawStatus
        : undefined;
    const result = await listAdminPayments(limit, offset, status);
    res.json({
      payments: result.payments,
      pagination: { total: result.total, limit: result.limit, offset: result.offset },
    });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les paiements.');
  }
});

app.post('/api/admin/payments/:id/review', rateLimitSensitive(20, 60_000, 'admin_payment_review'), async (req: AuthRequest, res) => {
  try {
    const paymentId = Number(req.params.id);
    const decision = req.body?.decision;
    if (!Number.isInteger(paymentId) || paymentId <= 0) {
      res.status(400).json({ error: 'Identifiant paiement invalide.' });
      return;
    }
    if (decision !== 'approved' && decision !== 'rejected') {
      res.status(400).json({ error: 'Décision invalide.' });
      return;
    }

    const rejectionReason = typeof req.body?.rejectionReason === 'string' ? req.body.rejectionReason : '';

    const updated = await reviewPaymentByAdmin(
      req.account!.profile.id,
      req.account!.profile.email,
      paymentId,
      decision,
      req.ip ?? '',
      rejectionReason
    );
    res.json({ payment: updated });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de traiter ce paiement.', 400);
  }
});

app.get('/api/admin/audit-logs', async (req: AuthRequest, res) => {
  try {
    const { limit, offset } = parsePagination(req.query, 50, 100);
    const actionFilter = typeof req.query.action === 'string' ? req.query.action : undefined;
    const result = await listAuditLogs(limit, offset, actionFilter);
    res.json({
      logs: result.logs,
      pagination: { total: result.total, limit: result.limit, offset: result.offset },
    });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger le journal d’audit.');
  }
});

// Phase 3: Real Football Data API Routes (always fresh, zero cache)
app.use(['/api/football', '/api/ai'], (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

app.get('/api/football/live-pulse', (_req, res) => {
  res.json({
    serverTime: new Date().toISOString(),
    ...getLivePulseStatus(),
  });
});

app.get('/api/football/competitions', async (_req, res) => {
  try {
    const competitions = await getCompetitionsList();
    res.json({ competitions });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les compétitions.');
  }
});

app.get('/api/football/matches', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const rawComp = typeof req.query.competition === 'string' ? req.query.competition.trim().slice(0, 40) : undefined;
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : undefined;
    const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : undefined;

    if (rawDate && !isValidYmdDate(rawDate)) {
      res.status(400).json({ error: 'Format de date invalide (YYYY-MM-DD attendu).' });
      return;
    }
    if (rawStatus && !['all', 'live', 'upcoming', 'finished'].includes(rawStatus)) {
      res.status(400).json({ error: 'Filtre de statut invalide.' });
      return;
    }

    const includeAiAnalysis = Boolean(req.account && (req.account.isVip || req.account.isAdmin));
    const matches = await getMatchesList({
      competitionCode: rawComp || undefined,
      status: rawStatus || undefined,
      date: rawDate || undefined,
      search: rawSearch || undefined,
      includeAiAnalysis,
    });
    res.json({
      matches,
      serverTime: new Date().toISOString(),
      livePulse: getLivePulseStatus(),
    });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les matchs.');
  }
});

app.get('/api/football/standings', async (_req, res) => {
  try {
    const standings = await getStandingsGrouped();
    res.json({ standings });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les classements.');
  }
});

// Zero-API-Key Open Sports Data Providers Hub (strictly Admin-only to protect source architecture)
app.use('/api/data-providers', requireAuth, requireAdmin, adminApiLimiter);

app.get('/api/data-providers/open', async (_req, res) => {
  try {
    const snapshot = await getOpenDataHubSnapshot();
    res.json(snapshot);
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les sources de données.');
  }
});

app.get('/api/data-providers/club', async (req, res) => {
  try {
    const name = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 60) : 'Arsenal';
    const result = await searchOpenClubProfile(name || 'Arsenal');
    res.json(result);
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger le profil du club.');
  }
});

app.get('/api/data-providers/leaders', async (req, res) => {
  try {
    const league = typeof req.query.league === 'string' ? req.query.league.trim().slice(0, 30) : 'eng.1';
    const result = await fetchEspnLeagueLeaders(league);
    res.json(result);
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les classements buteurs.');
  }
});

app.get('/api/data-providers/weather', async (req, res) => {
  try {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const validLat = Number.isFinite(lat) && lat >= -90 && lat <= 90 ? lat : 51.5549;
    const validLon = Number.isFinite(lon) && lon >= -180 && lon <= 180 ? lon : -0.1084;
    const venue = typeof req.query.venue === 'string' ? req.query.venue.trim().slice(0, 80) : 'Emirates Stadium, Londres';
    const result = await fetchOpenMeteoVenueWeather(validLat, validLon, venue);
    res.json(result);
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger la météo du stade.');
  }
});

// Admin Data Management & Manual Sync
app.get('/api/admin/data/status', async (_req: AuthRequest, res) => {
  try {
    const status = await getDataSyncStatus();
    res.json(status);
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger l’état de synchronisation.');
  }
});

app.post('/api/admin/data/sync', rateLimitSensitive(6, 60_000, 'admin_sync'), async (req: AuthRequest, res) => {
  try {
    const result = await runFootballSync('manual');
    await createAuditLog({
      actorUserId: req.account!.profile.id,
      actorEmail: req.account!.profile.email,
      action: 'MANUAL_FOOTBALL_SYNC',
      targetEntity: 'sync_runs',
      detailsJson: result,
      ipAddress: req.ip ?? '',
    });
    res.json(result);
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de lancer la synchronisation.');
  }
});

// Phase 4: KOVIX07 AI Statistical Engine Routes (strictly VIP / Admin)
app.get('/api/ai/overview', requireAuth, authApiLimiter, requireVip, async (_req: AuthRequest, res) => {
  try {
    const overview = await getAiOverviewData();
    res.json(overview);
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger l’aperçu KOVIX07 AI.');
  }
});

app.post('/api/admin/ai/recompute', rateLimitSensitive(5, 60_000, 'admin_ai_recompute'), async (req: AuthRequest, res) => {
  try {
    const result = await runKovixAiEngine();
    await createAuditLog({
      actorUserId: req.account!.profile.id,
      actorEmail: req.account!.profile.email,
      action: 'MANUAL_AI_RECOMPUTE',
      targetEntity: 'match_ai_analyses',
      detailsJson: result,
      ipAddress: req.ip ?? '',
    });
    res.json(result);
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de recalculer les analyses.');
  }
});

// Phase 5: Predictions, Coupons, History, Subscriptions & Platform Settings
app.get('/api/settings/public', async (_req, res) => {
  try {
    const settings = await getPlatformSettings();
    res.json({ settings });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les paramètres.');
  }
});

app.get('/api/predictions/free', requireAuth, authApiLimiter, requireVip, async (_req: AuthRequest, res) => {
  try {
    const predictionsList = await getPublishedPredictionsByTier('free');
    res.json({ predictions: predictionsList });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les pronostics.');
  }
});

app.get('/api/predictions/vip', requireAuth, authApiLimiter, requireVip, async (_req: AuthRequest, res) => {
  try {
    const predictionsList = await getPublishedPredictionsByTier('vip');
    res.json({ predictions: predictionsList });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les pronostics VIP.');
  }
});

app.get('/api/predictions/history', requireAuth, authApiLimiter, requireVip, async (_req: AuthRequest, res) => {
  try {
    const history = await getPublicPredictionsHistory();
    res.json(history);
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger l’historique.');
  }
});

app.get('/api/coupons/free', requireAuth, authApiLimiter, requireVip, async (_req: AuthRequest, res) => {
  try {
    const list = await getCouponsByTier('free');
    res.json({ coupons: list });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les coupons.');
  }
});

app.get('/api/coupons/vip', requireAuth, authApiLimiter, requireVip, async (_req: AuthRequest, res) => {
  try {
    const list = await getCouponsByTier('vip');
    res.json({ coupons: list });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les coupons VIP.');
  }
});

// Admin Phase 5 management routes
app.get('/api/admin/predictions', async (_req: AuthRequest, res) => {
  try {
    const predictionsList = await getAdminAllPredictions();
    res.json({ predictions: predictionsList });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les pronostics.');
  }
});

app.post('/api/admin/predictions/generate', rateLimitSensitive(5, 60_000, 'admin_pred_gen'), async (req: AuthRequest, res) => {
  try {
    const result = await generatePredictionsAndCoupons(req.account!.profile.id);
    await createAuditLog({
      actorUserId: req.account!.profile.id,
      actorEmail: req.account!.profile.email,
      action: 'GENERATE_PREDICTIONS_AND_COUPONS',
      targetEntity: 'predictions',
      detailsJson: result,
      ipAddress: req.ip ?? '',
    });
    res.json(result);
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de générer les pronostics.');
  }
});

app.patch('/api/admin/predictions/:id', rateLimitSensitive(30, 60_000, 'admin_pred_patch'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const updated = await adminUpdatePrediction(
      req.account!.profile.id,
      req.account!.profile.email,
      id,
      {
        tier: req.body?.tier === 'vip' ? 'vip' : req.body?.tier === 'free' ? 'free' : undefined,
        isPublished: typeof req.body?.isPublished === 'boolean' ? req.body.isPublished : undefined,
        status: req.body?.status === 'void' ? 'void' : undefined,
      },
      req.ip ?? ''
    );
    res.json({ prediction: updated });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de modifier ce pronostic.', 400);
  }
});

app.get('/api/admin/subscriptions', async (req: AuthRequest, res) => {
  try {
    const { limit, offset } = parsePagination(req.query, 100, 100);
    const result = await listAdminSubscriptions(limit, offset);
    res.json({
      subscriptions: result.subscriptions,
      pagination: { total: result.total, limit: result.limit, offset: result.offset },
    });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les abonnements.');
  }
});

app.post('/api/admin/subscriptions/:id/manage', rateLimitSensitive(20, 60_000, 'admin_sub_manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const action = req.body?.action;
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    if (!['activate_30d', 'activate_1y', 'activate_lifetime', 'suspend', 'expire'].includes(action)) {
      res.status(400).json({ error: 'Action invalide.' });
      return;
    }
    const updated = await adminManageSubscription(
      req.account!.profile.id,
      req.account!.profile.email,
      id,
      action,
      req.ip ?? ''
    );
    res.json({ subscription: updated });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de modifier cet abonnement.', 400);
  }
});

app.get('/api/admin/settings', async (_req: AuthRequest, res) => {
  try {
    const settings = await getPlatformSettings();
    res.json({ settings });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible de charger les paramètres.');
  }
});

app.patch('/api/admin/settings', rateLimitSensitive(15, 60_000, 'admin_settings'), async (req: AuthRequest, res) => {
  try {
    const settings = await updatePlatformSettings(
      req.account!.profile.id,
      req.account!.profile.email,
      req.body || {},
      req.ip ?? ''
    );
    res.json({ settings });
  } catch (error: unknown) {
    sendSafeError(res, error, 'Impossible d’enregistrer les paramètres.', 400);
  }
});

// Ensure unknown /api/* routes always return structured JSON 404 rather than falling back to index.html
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'Endpoint API introuvable.' });
});

// Safe API fallback error handler preventing stack-trace leakage
app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled API error:', err);
  if (!res.headersSent) {
    res.status(500).json({ error: 'Une erreur serveur inattendue est survenue.' });
  }
});

// Mount Vite dev middleware or serve static production build
async function startServer() {
  const httpServer = createHttpServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env['PORT'] || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`KOVIX07 server listening on http://0.0.0.0:${port}`);

    // Warm up SQL connection once before running startup purge & background syncs
    void waitForDatabase(6, 2500).then((ready) => {
      if (!ready) {
        console.warn('Initial SQL warmup failed; periodic background jobs will retry automatically.');
        return;
      }

      purgeExpiredFinishedMatches(FINISHED_MATCH_RETENTION_DAYS)
        .then((res) => {
          if (res.deletedMatchesCount > 0 || res.deletedEmptyCouponsCount > 0) {
            console.log(
              `Purge 7j effectuée (<= ${res.cutoffDate}): ${res.deletedMatchesCount} matchs terminés supprimés, ${res.deletedEmptyCouponsCount} coupons vides nettoyés.`
            );
          }
        })
        .catch((err) => {
          console.warn('Initial 7-day finished match purge warning:', err instanceof Error ? err.message : String(err));
        });

      setTimeout(() => {
        runFootballSync('auto').catch((err) => {
          console.warn('Initial background football sync warning:', err instanceof Error ? err.message : String(err));
        });
      }, 3000);

      setTimeout(() => {
        runLiveScoreboardSync().catch((err) => {
          console.warn('Initial live 60s sync warning:', err instanceof Error ? err.message : String(err));
        });
      }, 45 * 1000);
    });

    setInterval(() => {
      purgeExpiredFinishedMatches(FINISHED_MATCH_RETENTION_DAYS).catch((err) => {
        console.warn('Scheduled 7-day finished match purge warning:', err instanceof Error ? err.message : String(err));
      });
    }, 6 * 60 * 60 * 1000);

    setInterval(() => {
      runFootballSync('auto').catch((err) => {
        console.warn('Scheduled football sync warning:', err instanceof Error ? err.message : String(err));
      });
    }, 10 * 60 * 1000);

    setInterval(() => {
      runLiveScoreboardSync().catch((err) => {
        console.warn('Scheduled live 60s sync warning:', err instanceof Error ? err.message : String(err));
      });
    }, 60 * 1000);
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
