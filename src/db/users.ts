import crypto from 'crypto';
import { and, count, desc, eq, gt, gte, inArray, ne, sql } from 'drizzle-orm';
import { db, isUniqueViolation } from './index.ts';
import {
  auditLogs,
  payments,
  platformSettings,
  profiles,
  subscriptions,
  userRoles,
} from './schema.ts';
import {
  getVipPlanDefinition,
  isValidVipPlanCode,
  LIFETIME_EXPIRES_AT_ISO,
  type VipPlanCode,
} from '../lib/vipPlans.ts';
import { AppError, redactSensitiveData } from '../middleware/security.ts';

const ADVISORY_LOCK_BOOTSTRAP_ADMIN = 7007001;
const ADVISORY_LOCK_ROLE_MUTATION = 7007002;
const ADVISORY_LOCK_PAYMENT_BASE = 7100000;
const MAX_PENDING_PAYMENTS_PER_USER = 3;
const MAX_PAYMENTS_PER_24H_PER_USER = 10;

function timingSafeSecretEquals(provided: string, expected: string): boolean {
  const digestA = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export interface StoredProofImage {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string; // pure base64 payload (no data: prefix)
  name: string;
  size: number;
}

function detectImageMimeFromMagicBytes(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

const MAX_PROOF_IMAGES = 3;
const MAX_SINGLE_PROOF_BYTES = 500 * 1024;

function parseAndValidateProofImages(raw: unknown): StoredProofImage[] {
  if (!Array.isArray(raw)) return [];
  if (raw.length > MAX_PROOF_IMAGES) {
    throw new Error(`Maximum ${MAX_PROOF_IMAGES} captures d’écran autorisées par demande.`);
  }
  const validated: StoredProofImage[] = [];
  for (let idx = 0; idx < raw.length; idx++) {
    const item = raw[idx] as { dataUrl?: unknown; name?: unknown } | null;
    if (!item || typeof item !== 'object' || typeof item.dataUrl !== 'string') {
      throw new Error('Format de capture d’écran invalide.');
    }
    const match = item.dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      throw new Error('Seules les images JPG, PNG ou WEBP sont acceptées.');
    }
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > MAX_SINGLE_PROOF_BYTES) {
      throw new Error('Chaque capture d’écran doit faire moins de 500 Ko après optimisation.');
    }
    const verifiedMime = detectImageMimeFromMagicBytes(buffer);
    if (!verifiedMime) {
      throw new Error('Le fichier fourni n’est pas une image valide (JPG, PNG ou WEBP).');
    }
    const cleanName =
      typeof item.name === 'string'
        ? item.name.replace(/[^\w.\-\s()]/g, '').trim().slice(0, 80) || `capture-${idx + 1}`
        : `capture-${idx + 1}`;
    validated.push({
      mime: verifiedMime,
      data: buffer.toString('base64'),
      name: cleanName,
      size: buffer.length,
    });
  }
  return validated;
}

function getProofCount(proofImagesJson: unknown): number {
  return Array.isArray(proofImagesJson) ? proofImagesJson.length : 0;
}

export interface AccountContext {
  profile: typeof profiles.$inferSelect;
  roles: string[];
  isAdmin: boolean;
  isVip: boolean;
  activeSubscription: typeof subscriptions.$inferSelect | null;
}

export async function createAuditLog(params: {
  actorUserId?: number | null;
  actorEmail?: string;
  action: string;
  targetEntity: string;
  targetId?: string;
  detailsJson?: Record<string, unknown>;
  ipAddress?: string;
}) {
  try {
    const sanitizedDetails = params.detailsJson
      ? (redactSensitiveData(params.detailsJson) as Record<string, unknown>)
      : null;
    await db.insert(auditLogs).values({
      actorUserId: params.actorUserId ?? null,
      actorEmail: (params.actorEmail ?? 'system').slice(0, 160),
      action: params.action.slice(0, 80),
      targetEntity: params.targetEntity.slice(0, 80),
      targetId: (params.targetId ?? '').slice(0, 120),
      detailsJson: sanitizedDetails,
      ipAddress: (params.ipAddress ?? '').slice(0, 64),
    });
  } catch (error) {
    console.error('Failed to write audit log:', error instanceof Error ? error.message : String(error));
  }
}

export async function syncUserProfile(
  uid: string,
  email: string,
  fullName = '',
  phone = ''
) {
  try {
    const cleanEmail = email.trim().toLowerCase();
    const existingRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, uid))
      .limit(1);

    let profile: typeof profiles.$inferSelect;

    if (existingRows.length === 0) {
      const inserted = await db
        .insert(profiles)
        .values({
          uid,
          email: cleanEmail,
          fullName: fullName.trim(),
          phone: phone.trim(),
        })
        .onConflictDoUpdate({
          target: profiles.uid,
          set: {
            email: cleanEmail,
            updatedAt: new Date(),
          },
        })
        .returning();
      profile = inserted[0];
    } else {
      const updated = await db
        .update(profiles)
        .set({
          email: cleanEmail,
          ...(fullName.trim() && !existingRows[0].fullName ? { fullName: fullName.trim() } : {}),
          updatedAt: new Date(),
        })
        .where(eq(profiles.uid, uid))
        .returning();
      profile = updated[0];
    }

    // Ensure baseline 'user' role exists (never auto-grant admin during profile sync)
    await db
      .insert(userRoles)
      .values({ userId: profile.id, role: 'user' })
      .onConflictDoNothing();

    return profile;
  } catch (error) {
    console.error('Database profile sync failed:', error);
    throw new Error('Erreur lors de la synchronisation du profil.', { cause: error });
  }
}

export async function getAccountContextByUid(uid: string): Promise<AccountContext | null> {
  try {
    const profileRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, uid))
      .limit(1);

    if (profileRows.length === 0) return null;
    const profile = profileRows[0];

    const now = new Date();
    const [roleRows, activeSubs] = await Promise.all([
      db
        .select({ role: userRoles.role })
        .from(userRoles)
        .where(eq(userRoles.userId, profile.id)),
      db
        .select()
        .from(subscriptions)
        .where(
          and(
            eq(subscriptions.userId, profile.id),
            eq(subscriptions.status, 'active'),
            gt(subscriptions.expiresAt, now)
          )
        )
        .orderBy(desc(subscriptions.expiresAt))
        .limit(1),
    ]);

    const roles = roleRows.map((r) => r.role);

    return {
      profile,
      roles,
      isAdmin: roles.includes('admin'),
      isVip: activeSubs.length > 0,
      activeSubscription: activeSubs[0] ?? null,
    };
  } catch (error) {
    console.error('Failed to load account context:', error);
    throw new Error('Erreur lors du chargement du compte.', { cause: error });
  }
}

export async function countAdmins(): Promise<number> {
  try {
    const rows = await db
      .select({ total: count() })
      .from(userRoles)
      .where(eq(userRoles.role, 'admin'));
    return Number(rows[0]?.total ?? 0);
  } catch (error) {
    console.error('Failed to count admins:', error);
    throw new Error('Erreur serveur lors de la vérification des rôles.', { cause: error });
  }
}

export async function claimFirstAdmin(
  profileId: number,
  email: string,
  emailVerified: boolean,
  secret: string | undefined,
  ipAddress: string
): Promise<{ ok: boolean; status: number; message: string }> {
  const cleanCallerEmail = email.trim().toLowerCase();
  const envEmail = process.env['ADMIN_BOOTSTRAP_EMAIL']?.trim().toLowerCase();
  const envSecret = process.env['ADMIN_BOOTSTRAP_SECRET']?.trim();

  // Both ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_SECRET are strictly mandatory
  if (!envEmail || !envSecret) {
    await createAuditLog({
      actorUserId: profileId,
      actorEmail: cleanCallerEmail,
      action: 'BOOTSTRAP_ADMIN_REJECTED_UNCONFIGURED',
      targetEntity: 'user_roles',
      targetId: String(profileId),
      ipAddress,
    });
    return {
      ok: false,
      status: 503,
      message:
        'Initialisation administrateur désactivée : ADMIN_BOOTSTRAP_EMAIL et ADMIN_BOOTSTRAP_SECRET doivent être configurés sur le serveur.',
    };
  }

  if (envSecret.length < 12) {
    return {
      ok: false,
      status: 503,
      message: 'ADMIN_BOOTSTRAP_SECRET doit contenir au moins 12 caractères.',
    };
  }

  if (!emailVerified) {
    await createAuditLog({
      actorUserId: profileId,
      actorEmail: cleanCallerEmail,
      action: 'BOOTSTRAP_ADMIN_REJECTED_UNVERIFIED_EMAIL',
      targetEntity: 'user_roles',
      targetId: String(profileId),
      ipAddress,
    });
    return {
      ok: false,
      status: 403,
      message: 'Une adresse e-mail vérifiée est obligatoire pour devenir administrateur initial.',
    };
  }

  if (!cleanCallerEmail || cleanCallerEmail !== envEmail) {
    await createAuditLog({
      actorUserId: profileId,
      actorEmail: cleanCallerEmail,
      action: 'BOOTSTRAP_ADMIN_REJECTED_EMAIL_MISMATCH',
      targetEntity: 'user_roles',
      targetId: String(profileId),
      ipAddress,
    });
    return {
      ok: false,
      status: 403,
      message: 'Seule l’adresse administrateur configurée peut initialiser ce rôle.',
    };
  }

  if (typeof secret !== 'string' || !secret.trim() || !timingSafeSecretEquals(secret.trim(), envSecret)) {
    await createAuditLog({
      actorUserId: profileId,
      actorEmail: cleanCallerEmail,
      action: 'BOOTSTRAP_ADMIN_REJECTED_INVALID_SECRET',
      targetEntity: 'user_roles',
      targetId: String(profileId),
      ipAddress,
    });
    return {
      ok: false,
      status: 403,
      message: 'Code de configuration administrateur invalide.',
    };
  }

  try {
    const claimed = await db.transaction(async (tx) => {
      // Transaction-scoped PostgreSQL advisory lock prevents two concurrent bootstrap calls from succeeding
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_BOOTSTRAP_ADMIN})`);
      const existingAdmins = await tx
        .select({ total: count() })
        .from(userRoles)
        .where(eq(userRoles.role, 'admin'));
      if (Number(existingAdmins[0]?.total ?? 0) > 0) {
        return false;
      }

      await tx
        .insert(userRoles)
        .values({ userId: profileId, role: 'admin', assignedBy: profileId })
        .onConflictDoNothing();
      return true;
    });

    if (!claimed) {
      await createAuditLog({
        actorUserId: profileId,
        actorEmail: cleanCallerEmail,
        action: 'BOOTSTRAP_ADMIN_REJECTED_ALREADY_INITIALIZED',
        targetEntity: 'user_roles',
        targetId: String(profileId),
        ipAddress,
      });
      return {
        ok: false,
        status: 409,
        message: 'Un administrateur existe déjà. Cette opération est définitivement verrouillée.',
      };
    }

    await createAuditLog({
      actorUserId: profileId,
      actorEmail: cleanCallerEmail,
      action: 'CLAIM_INITIAL_ADMIN',
      targetEntity: 'user_roles',
      targetId: String(profileId),
      detailsJson: { role: 'admin' },
      ipAddress,
    });

    return {
      ok: true,
      status: 200,
      message: 'Rôle administrateur initial attribué avec succès.',
    };
  } catch (error) {
    console.error('Failed to claim initial admin:', error instanceof Error ? error.message : String(error));
    throw new AppError('Impossible d’attribuer le rôle administrateur.', 500);
  }
}

export async function updateOwnProfile(
  profileId: number,
  data: { fullName?: string; phone?: string; country?: string }
) {
  try {
    const updated = await db
      .update(profiles)
      .set({
        ...(typeof data.fullName === 'string' ? { fullName: data.fullName.trim().slice(0, 120) } : {}),
        ...(typeof data.phone === 'string' ? { phone: data.phone.trim().slice(0, 40) } : {}),
        ...(typeof data.country === 'string' ? { country: data.country.trim().slice(0, 80) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, profileId))
      .returning();
    return updated[0];
  } catch (error) {
    console.error('Failed to update profile:', error);
    throw new Error('Impossible de mettre à jour le profil.', { cause: error });
  }
}

export async function getUserPayments(userId: number, limit = 50, offset = 0) {
  try {
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 100);
    const safeOffset = Math.max(0, Math.trunc(offset));
    const rows = await db
      .select({
        id: payments.id,
        userId: payments.userId,
        subscriptionId: payments.subscriptionId,
        planCode: payments.planCode,
        provider: payments.provider,
        amountXof: payments.amountXof,
        currency: payments.currency,
        senderPhone: payments.senderPhone,
        reference: payments.reference,
        proofNote: payments.proofNote,
        proofImagesJson: payments.proofImagesJson,
        rejectionReason: payments.rejectionReason,
        status: payments.status,
        reviewedAt: payments.reviewedAt,
        createdAt: payments.createdAt,
        planName: subscriptions.planName,
        isLifetime: subscriptions.isLifetime,
        subscriptionExpiresAt: subscriptions.expiresAt,
      })
      .from(payments)
      .leftJoin(subscriptions, eq(payments.subscriptionId, subscriptions.id))
      .where(eq(payments.userId, userId))
      .orderBy(desc(payments.createdAt))
      .limit(safeLimit)
      .offset(safeOffset);

    return rows.map(({ proofImagesJson, ...rest }) => ({
      ...rest,
      proofImagesCount: getProofCount(proofImagesJson),
    }));
  } catch (error) {
    console.error('Failed to load user payments:', error instanceof Error ? error.message : String(error));
    throw new AppError('Impossible de charger vos paiements.', 500);
  }
}

export async function getPaymentProofImage(
  paymentId: number,
  imageIndex: number,
  callerUserId: number,
  isAdmin: boolean
): Promise<{ mime: 'image/jpeg' | 'image/png' | 'image/webp'; buffer: Buffer; name: string } | null> {
  const rows = await db
    .select({
      userId: payments.userId,
      proofImagesJson: payments.proofImagesJson,
    })
    .from(payments)
    .where(eq(payments.id, paymentId))
    .limit(1);

  if (rows.length === 0) return null;
  if (!isAdmin && rows[0].userId !== callerUserId) {
    throw new Error('FORBIDDEN');
  }

  const list = Array.isArray(rows[0].proofImagesJson) ? (rows[0].proofImagesJson as StoredProofImage[]) : [];
  if (imageIndex < 0 || imageIndex >= list.length) return null;
  const img = list[imageIndex];
  if (!img?.data || !img?.mime) return null;

  const buffer = Buffer.from(img.data, 'base64');
  const verifiedMime = detectImageMimeFromMagicBytes(buffer);
  if (!verifiedMime) return null;
  return { mime: verifiedMime, buffer, name: img.name || `preuve-${paymentId}-${imageIndex + 1}` };
}

export async function createManualPaymentRequest(
  userId: number,
  userEmail: string,
  data: {
    planCode?: string;
    senderPhone: string;
    reference: string;
    proofNote?: string;
    proofImages?: unknown;
  },
  ipAddress: string
) {
  try {
    const planCode: VipPlanCode = isValidVipPlanCode(data.planCode) ? data.planCode : 'monthly';
    const planDef = getVipPlanDefinition(planCode);

    const cleanRef = data.reference.trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 80);
    const cleanPhone = data.senderPhone.trim().slice(0, 40);
    const cleanProof = (data.proofNote ?? '').trim().slice(0, 350);

    if (!/^[+\d\s().-]{6,40}$/.test(cleanPhone)) {
      throw new AppError('Format du numéro de téléphone invalide.', 400);
    }
    if (!/^[A-Z0-9._\-\/\s]{4,80}$/.test(cleanRef)) {
      throw new AppError('Format de référence de transaction invalide.', 400);
    }

    const validatedImages = parseAndValidateProofImages(data.proofImages);
    if (validatedImages.length === 0) {
      throw new AppError('Veuillez joindre au moins une capture d’écran du dépôt MTN MoMo.', 400);
    }

    const priceSettingKey =
      planCode === 'lifetime'
        ? 'vip_lifetime_price_xof'
        : planCode === 'yearly'
        ? 'vip_yearly_price_xof'
        : 'vip_monthly_price_xof';

    const { payment, priceXof } = await db.transaction(async (tx) => {
      // Serialize payment submissions per user to prevent concurrent limit bypasses
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_PAYMENT_BASE + userId})`);

      const [pendingCountRow] = await tx
        .select({ total: count() })
        .from(payments)
        .where(and(eq(payments.userId, userId), eq(payments.status, 'pending')));
      if (Number(pendingCountRow?.total ?? 0) >= MAX_PENDING_PAYMENTS_PER_USER) {
        throw new AppError(
          `Vous avez déjà ${MAX_PENDING_PAYMENTS_PER_USER} demandes de paiement en attente. Patientez avant d’en soumettre une nouvelle.`,
          429
        );
      }

      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const [dailyCountRow] = await tx
        .select({ total: count() })
        .from(payments)
        .where(and(eq(payments.userId, userId), gte(payments.createdAt, dayAgo)));
      if (Number(dailyCountRow?.total ?? 0) >= MAX_PAYMENTS_PER_24H_PER_USER) {
        throw new AppError('Limite quotidienne de demandes de paiement atteinte. Réessayez demain.', 429);
      }

      // Case-insensitive duplicate check prevents submitting 'tx-123' and 'TX-123'
      const existingRef = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(sql`lower(${payments.reference}) = lower(${cleanRef})`)
        .limit(1);
      if (existingRef.length > 0) {
        throw new AppError('Cette référence de paiement a déjà été soumise.', 409);
      }

      const priceRows = await tx
        .select({ value: platformSettings.value })
        .from(platformSettings)
        .where(eq(platformSettings.key, priceSettingKey))
        .limit(1);
      const configuredPrice = Number(priceRows[0]?.value ?? planDef.defaultPriceXof);
      const computedPrice =
        Number.isInteger(configuredPrice) && configuredPrice >= 500
          ? configuredPrice
          : planDef.defaultPriceXof;

      const subRows = await tx
        .insert(subscriptions)
        .values({
          userId,
          planCode,
          planName: planDef.name,
          priceXof: computedPrice,
          isLifetime: planDef.isLifetime,
          status: 'pending',
        })
        .returning();

      const payRows = await tx
        .insert(payments)
        .values({
          userId,
          subscriptionId: subRows[0].id,
          planCode,
          provider: 'mtn_momo_benin',
          amountXof: computedPrice,
          currency: 'XOF',
          senderPhone: cleanPhone,
          reference: cleanRef,
          proofNote: cleanProof,
          proofImagesJson: validatedImages,
          rejectionReason: '',
          status: 'pending',
        })
        .returning({
          id: payments.id,
          userId: payments.userId,
          subscriptionId: payments.subscriptionId,
          planCode: payments.planCode,
          provider: payments.provider,
          amountXof: payments.amountXof,
          currency: payments.currency,
          senderPhone: payments.senderPhone,
          reference: payments.reference,
          proofNote: payments.proofNote,
          status: payments.status,
          createdAt: payments.createdAt,
        });

      return {
        payment: { ...payRows[0], proofImagesCount: validatedImages.length, planName: planDef.name },
        priceXof: computedPrice,
      };
    });

    await createAuditLog({
      actorUserId: userId,
      actorEmail: userEmail,
      action: 'SUBMIT_MANUAL_PAYMENT',
      targetEntity: 'payments',
      targetId: String(payment.id),
      detailsJson: {
        planCode,
        planName: planDef.name,
        reference: cleanRef,
        amountXof: priceXof,
        proofImagesCount: validatedImages.length,
      },
      ipAddress,
    });

    return payment;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isUniqueViolation(error)) {
      throw new AppError('Cette référence de paiement a déjà été soumise.', 409);
    }
    console.error('Failed to submit payment request:', error instanceof Error ? error.message : String(error));
    const msg =
      error instanceof Error &&
      (error.message.includes('invalide') ||
        error.message.includes('déjà été soumise') ||
        error.message.includes('capture') ||
        error.message.includes('JPG') ||
        error.message.includes('500 Ko') ||
        error.message.includes('image'))
        ? error.message
        : 'Impossible d’enregistrer la référence de paiement (référence déjà utilisée ou invalide).';
    throw new AppError(msg, 400);
  }
}

export async function listAdminUsers(limit = 50, offset = 0) {
  try {
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 100);
    const safeOffset = Math.max(0, Math.trunc(offset));

    const [totalRow] = await db.select({ total: count() }).from(profiles);
    const pageProfiles = await db
      .select()
      .from(profiles)
      .orderBy(desc(profiles.createdAt))
      .limit(safeLimit)
      .offset(safeOffset);

    if (pageProfiles.length === 0) {
      return { users: [], total: Number(totalRow?.total ?? 0), limit: safeLimit, offset: safeOffset };
    }

    const userIds = pageProfiles.map((p) => p.id);
    const [pageRoles, pageSubs] = await Promise.all([
      db.select().from(userRoles).where(inArray(userRoles.userId, userIds)),
      db
        .select()
        .from(subscriptions)
        .where(inArray(subscriptions.userId, userIds))
        .orderBy(desc(subscriptions.createdAt)),
    ]);

    const users = pageProfiles.map((p) => {
      const roles = pageRoles.filter((r) => r.userId === p.id).map((r) => r.role);
      const latestSub = pageSubs.find((s) => s.userId === p.id) ?? null;
      return {
        ...p,
        roles,
        latestSubscription: latestSub,
      };
    });

    return { users, total: Number(totalRow?.total ?? 0), limit: safeLimit, offset: safeOffset };
  } catch (error) {
    console.error('Failed to list admin users:', error instanceof Error ? error.message : String(error));
    throw new AppError('Impossible de charger la liste des utilisateurs.', 500);
  }
}

export async function assignUserRoleByAdmin(
  actorId: number,
  actorEmail: string,
  targetUserId: number,
  role: 'user' | 'admin' | 'analyst' | 'moderator',
  actionType: 'grant' | 'revoke',
  ipAddress: string
) {
  // No user — not even an administrator — may modify their own roles
  if (targetUserId === actorId) {
    await createAuditLog({
      actorUserId: actorId,
      actorEmail,
      action: 'SELF_ROLE_MODIFICATION_BLOCKED',
      targetEntity: 'user_roles',
      targetId: String(targetUserId),
      detailsJson: { role, actionType },
      ipAddress,
    });
    throw new AppError('Vous ne pouvez pas modifier vos propres rôles.', 403);
  }

  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_ROLE_MUTATION})`);

      const targetRows = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.id, targetUserId))
        .limit(1);
      if (targetRows.length === 0) {
        throw new AppError('Utilisateur cible introuvable.', 404);
      }

      if (actionType === 'grant') {
        await tx
          .insert(userRoles)
          .values({ userId: targetUserId, role, assignedBy: actorId })
          .onConflictDoNothing();
      } else {
        if (role === 'admin') {
          const [otherAdminRow] = await tx
            .select({ total: count() })
            .from(userRoles)
            .where(and(eq(userRoles.role, 'admin'), ne(userRoles.userId, targetUserId)));
          if (Number(otherAdminRow?.total ?? 0) === 0) {
            throw new AppError('Impossible de retirer le dernier administrateur de la plateforme.', 409);
          }
        }
        await tx
          .delete(userRoles)
          .where(and(eq(userRoles.userId, targetUserId), eq(userRoles.role, role)));
      }
    });

    await createAuditLog({
      actorUserId: actorId,
      actorEmail,
      action: actionType === 'grant' ? 'GRANT_ROLE' : 'REVOKE_ROLE',
      targetEntity: 'user_roles',
      targetId: String(targetUserId),
      detailsJson: { role },
      ipAddress,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to update user role:', error instanceof Error ? error.message : String(error));
    throw new AppError('Impossible de modifier le rôle utilisateur.', 500);
  }
}

export async function listAdminPayments(limit = 100, offset = 0, status?: 'pending' | 'approved' | 'rejected') {
  try {
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 100);
    const safeOffset = Math.max(0, Math.trunc(offset));
    const whereClause = status ? eq(payments.status, status) : undefined;

    const [totalRow] = whereClause
      ? await db.select({ total: count() }).from(payments).where(whereClause)
      : await db.select({ total: count() }).from(payments);

    const baseQuery = db
      .select({
        id: payments.id,
        userId: payments.userId,
        subscriptionId: payments.subscriptionId,
        planCode: payments.planCode,
        provider: payments.provider,
        amountXof: payments.amountXof,
        currency: payments.currency,
        senderPhone: payments.senderPhone,
        reference: payments.reference,
        proofNote: payments.proofNote,
        proofImagesJson: payments.proofImagesJson,
        rejectionReason: payments.rejectionReason,
        status: payments.status,
        reviewedAt: payments.reviewedAt,
        createdAt: payments.createdAt,
        userEmail: profiles.email,
        userName: profiles.fullName,
        planName: subscriptions.planName,
        isLifetime: subscriptions.isLifetime,
      })
      .from(payments)
      .innerJoin(profiles, eq(payments.userId, profiles.id))
      .leftJoin(subscriptions, eq(payments.subscriptionId, subscriptions.id));

    const rows = whereClause
      ? await baseQuery.where(whereClause).orderBy(desc(payments.createdAt)).limit(safeLimit).offset(safeOffset)
      : await baseQuery.orderBy(desc(payments.createdAt)).limit(safeLimit).offset(safeOffset);

    return {
      payments: rows.map(({ proofImagesJson, ...rest }) => ({
        ...rest,
        proofImagesCount: getProofCount(proofImagesJson),
        planName: rest.planName || getVipPlanDefinition(rest.planCode).name,
      })),
      total: Number(totalRow?.total ?? 0),
      limit: safeLimit,
      offset: safeOffset,
    };
  } catch (error) {
    console.error('Failed to list admin payments:', error instanceof Error ? error.message : String(error));
    throw new AppError('Impossible de charger les paiements.', 500);
  }
}

export async function reviewPaymentByAdmin(
  actorId: number,
  actorEmail: string,
  paymentId: number,
  decision: 'approved' | 'rejected',
  ipAddress: string,
  rejectionReason = ''
) {
  try {
    const cleanReason = rejectionReason.trim().slice(0, 300);

    const result = await db.transaction(async (tx) => {
      // Row-level lock prevents concurrent approve/reject race conditions
      const existing = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .for('update')
        .limit(1);

      if (existing.length === 0) {
        throw new AppError('Paiement introuvable.', 404);
      }

      const payment = existing[0];
      if (payment.status !== 'pending') {
        throw new Error('Ce paiement a déjà été traité.');
      }

      const planCode: VipPlanCode = isValidVipPlanCode(payment.planCode) ? payment.planCode : 'monthly';
      const planDef = getVipPlanDefinition(planCode);
      const now = new Date();

      let durationDays = planDef.durationDays;
      if (planCode === 'monthly') {
        const durationRows = await tx
          .select({ value: platformSettings.value })
          .from(platformSettings)
          .where(eq(platformSettings.key, 'vip_duration_days'))
          .limit(1);
        const parsedDays = Number(durationRows[0]?.value ?? 30);
        durationDays = Number.isInteger(parsedDays) && parsedDays >= 1 ? parsedDays : 30;
      }

      const updatedPayment = await tx
        .update(payments)
        .set({
          status: decision,
          rejectionReason: decision === 'rejected' ? cleanReason : '',
          reviewedBy: actorId,
          reviewedAt: now,
        })
        .where(and(eq(payments.id, paymentId), eq(payments.status, 'pending')))
        .returning({
          id: payments.id,
          userId: payments.userId,
          subscriptionId: payments.subscriptionId,
          planCode: payments.planCode,
          status: payments.status,
          rejectionReason: payments.rejectionReason,
          reviewedAt: payments.reviewedAt,
        });

      if (updatedPayment.length === 0) {
        throw new Error('Ce paiement a déjà été traité.');
      }

      if (payment.subscriptionId) {
        if (decision === 'approved') {
          const expiresAt = planDef.isLifetime
            ? new Date(LIFETIME_EXPIRES_AT_ISO)
            : new Date(now.getTime() + (durationDays ?? 30) * 24 * 60 * 60 * 1000);
          await tx
            .update(subscriptions)
            .set({
              planCode,
              planName: planDef.name,
              isLifetime: planDef.isLifetime,
              status: 'active',
              startsAt: now,
              expiresAt,
              updatedAt: now,
            })
            .where(and(eq(subscriptions.id, payment.subscriptionId), eq(subscriptions.userId, payment.userId)));
        } else {
          await tx
            .update(subscriptions)
            .set({
              status: 'rejected',
              updatedAt: now,
            })
            .where(and(eq(subscriptions.id, payment.subscriptionId), eq(subscriptions.userId, payment.userId)));
        }
      }

      return { updated: updatedPayment[0], payment, planDef };
    });

    await createAuditLog({
      actorUserId: actorId,
      actorEmail,
      action: decision === 'approved' ? 'APPROVE_PAYMENT_ACTIVATE_VIP' : 'REJECT_PAYMENT',
      targetEntity: 'payments',
      targetId: String(paymentId),
      detailsJson: {
        reference: result.payment.reference,
        planCode: result.planDef.code,
        planName: result.planDef.name,
        amountXof: result.payment.amountXof,
        userId: result.payment.userId,
        subscriptionId: result.payment.subscriptionId,
        ...(decision === 'rejected' && cleanReason ? { rejectionReason: cleanReason } : {}),
      },
      ipAddress,
    });

    return result.updated;
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to review payment:', error instanceof Error ? error.message : String(error));
    const msg =
      error instanceof Error &&
      (error.message.includes('introuvable') || error.message.includes('déjà été traité'))
        ? error.message
        : 'Impossible de traiter ce paiement.';
    throw new AppError(msg, error instanceof Error && error.message.includes('déjà été traité') ? 409 : 400);
  }
}

export async function listAuditLogs(limit = 50, offset = 0, actionFilter?: string) {
  try {
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 100);
    const safeOffset = Math.max(0, Math.trunc(offset));
    const cleanAction = actionFilter?.trim().slice(0, 80);
    const whereClause = cleanAction ? eq(auditLogs.action, cleanAction) : undefined;

    const [totalRow] = whereClause
      ? await db.select({ total: count() }).from(auditLogs).where(whereClause)
      : await db.select({ total: count() }).from(auditLogs);

    const logs = whereClause
      ? await db
          .select()
          .from(auditLogs)
          .where(whereClause)
          .orderBy(desc(auditLogs.createdAt))
          .limit(safeLimit)
          .offset(safeOffset)
      : await db
          .select()
          .from(auditLogs)
          .orderBy(desc(auditLogs.createdAt))
          .limit(safeLimit)
          .offset(safeOffset);

    return { logs, total: Number(totalRow?.total ?? 0), limit: safeLimit, offset: safeOffset };
  } catch (error) {
    console.error('Failed to load audit logs:', error instanceof Error ? error.message : String(error));
    throw new AppError('Impossible de charger le journal d’audit.', 500);
  }
}

export async function getAdminOverview() {
  try {
    const [usersCount] = await db.select({ total: count() }).from(profiles);
    const [pendingPayments] = await db
      .select({ total: count() })
      .from(payments)
      .where(eq(payments.status, 'pending'));
    const [activeSubs] = await db
      .select({ total: count() })
      .from(subscriptions)
      .where(and(eq(subscriptions.status, 'active'), gt(subscriptions.expiresAt, new Date())));
    const [logsCount] = await db.select({ total: count() }).from(auditLogs);

    return {
      totalUsers: Number(usersCount?.total ?? 0),
      pendingPayments: Number(pendingPayments?.total ?? 0),
      activeSubscriptions: Number(activeSubs?.total ?? 0),
      auditLogEntries: Number(logsCount?.total ?? 0),
    };
  } catch (error) {
    console.error('Failed to load admin overview:', error);
    throw new Error('Impossible de charger le tableau de bord.', { cause: error });
  }
}
