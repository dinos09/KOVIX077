import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getAccountContextByUid, syncUserProfile, type AccountContext } from '../db/users.ts';
import { recordSecurityEvent } from './security.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  account?: AccountContext;
}

let revocationCheckUnavailableLogged = false;

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function isRevocationLookupPermissionError(error: unknown): boolean {
  const code = (error as { code?: string } | undefined)?.code ?? '';
  return (
    code === 'auth/internal-error' ||
    code === 'auth/insufficient-permission' ||
    code === 'app/invalid-credential'
  );
}

async function verifyFirebaseBearerToken(token: string): Promise<DecodedIdToken> {
  try {
    // Check live token revocation whenever the runtime IAM account supports Firebase Auth lookup
    return await adminAuth.verifyIdToken(token, true);
  } catch (error: unknown) {
    if (!isRevocationLookupPermissionError(error)) {
      throw error;
    }
    if (!revocationCheckUnavailableLogged) {
      revocationCheckUnavailableLogged = true;
      console.warn(
        '[Auth] Firebase IAM revocation lookup unavailable in this runtime; verifying cryptographic token signature + server-side account status.'
      );
    }
    return await adminAuth.verifyIdToken(token, false);
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentification requise : jeton manquant.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 8192) {
    res.status(401).json({ error: 'Authentification requise : jeton invalide.' });
    return;
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await verifyFirebaseBearerToken(token);
  } catch (error: unknown) {
    const code = (error as { code?: string } | undefined)?.code ?? '';
    const ip = getClientIp(req);
    const path = `${req.baseUrl}${req.path}`;
    if (code === 'auth/id-token-revoked') {
      recordSecurityEvent({
        type: 'AUTH_TOKEN_REVOKED',
        ip,
        path,
        details: { code },
        alertThreshold: 3,
      });
      res.status(401).json({ error: 'Session révoquée. Veuillez vous reconnecter.' });
      return;
    }
    if (code === 'auth/user-disabled') {
      recordSecurityEvent({
        type: 'AUTH_USER_DISABLED',
        ip,
        path,
        details: { code },
        alertThreshold: 3,
      });
      res.status(403).json({ error: 'Compte désactivé.' });
      return;
    }
    recordSecurityEvent({
      type: 'AUTH_TOKEN_INVALID',
      ip,
      path,
      details: { code: code || 'invalid' },
      alertThreshold: 8,
    });
    res.status(401).json({ error: 'Session invalide ou expirée.' });
    return;
  }

  try {
    req.user = decoded;

    const existing = await getAccountContextByUid(decoded.uid);
    if (existing) {
      req.account = existing;
    } else {
      await syncUserProfile(
        decoded.uid,
        decoded.email ?? '',
        typeof decoded.name === 'string' ? decoded.name : ''
      );
      const created = await getAccountContextByUid(decoded.uid);
      if (created) {
        req.account = created;
      }
    }

    if (!req.account) {
      res.status(401).json({ error: 'Compte introuvable.' });
      return;
    }

    if (!req.account.profile.isActive) {
      recordSecurityEvent({
        type: 'ACCESS_DENIED_SUSPENDED',
        ip: getClientIp(req),
        path: `${req.baseUrl}${req.path}`,
        actorUserId: req.account.profile.id,
        actorEmail: req.account.profile.email,
        alertThreshold: 4,
      });
      res.status(403).json({ error: 'Compte suspendu.' });
      return;
    }

    next();
  } catch (error) {
    console.error('Account context load failed:', error instanceof Error ? error.message : String(error));
    res.status(503).json({ error: 'Service temporairement indisponible. Réessayez dans un instant.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 8192) {
    next();
    return;
  }

  try {
    const decoded = await verifyFirebaseBearerToken(token);
    req.user = decoded;

    let account = await getAccountContextByUid(decoded.uid);
    if (!account) {
      await syncUserProfile(
        decoded.uid,
        decoded.email ?? '',
        typeof decoded.name === 'string' ? decoded.name : ''
      );
      account = await getAccountContextByUid(decoded.uid);
    }

    if (account && account.profile.isActive) {
      req.account = account;
    }
  } catch {
    // Non-fatal on public/optional-auth routes; caller remains strictly unauthenticated
  }

  next();
};

export const requireVerifiedEmail = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void => {
  if (!req.user || req.user.email_verified !== true) {
    recordSecurityEvent({
      type: 'AUTH_UNVERIFIED_EMAIL',
      ip: getClientIp(req),
      path: `${req.baseUrl}${req.path}`,
      actorUserId: req.account?.profile.id ?? null,
      actorEmail: req.account?.profile.email,
      alertThreshold: 5,
    });
    res.status(403).json({
      error: 'Adresse e-mail non vérifiée. Veuillez valider votre e-mail avant cette action.',
    });
    return;
  }
  next();
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void => {
  if (!req.account || !req.account.isAdmin) {
    recordSecurityEvent({
      type: 'ACCESS_DENIED_ADMIN',
      ip: getClientIp(req),
      path: `${req.baseUrl}${req.path}`,
      actorUserId: req.account?.profile.id ?? null,
      actorEmail: req.account?.profile.email,
      alertThreshold: 3,
      persistAudit: true,
    });
    res.status(403).json({ error: 'Accès refusé : droits administrateur requis.' });
    return;
  }
  next();
};

export const requireVip = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void => {
  if (!req.account || (!req.account.isVip && !req.account.isAdmin)) {
    recordSecurityEvent({
      type: 'ACCESS_DENIED_VIP',
      ip: getClientIp(req),
      path: `${req.baseUrl}${req.path}`,
      actorUserId: req.account?.profile.id ?? null,
      actorEmail: req.account?.profile.email,
      alertThreshold: 6,
    });
    res.status(403).json({ error: 'Accès réservé aux abonnés VIP actifs.' });
    return;
  }
  next();
};
