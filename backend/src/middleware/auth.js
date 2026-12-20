import jwt from 'jsonwebtoken';
import { getTokenFromRequest } from '../lib/auth-cookie.js';
import { getJwtSecret } from '../lib/runtimeConfig.js';
import { prisma } from '../lib/prisma.js';

export function signToken(user, extra = {}) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      companyId: user.companyId,
      tv: user.tokenVersion ?? user.tv ?? 0,
      ...(extra.sid ? { sid: extra.sid } : {}),
    },
    getJwtSecret(),
    { expiresIn: extra.expiresIn || '7d' },
  );
}

async function sessionStillValid(payload) {
  if (!payload?.sub) return false;
  const user = await prisma.user.findUnique({ where: { id: payload.sub } });
  if (user) {
    if (!user.isActive) return false;
    if (payload.tv != null && Number(payload.tv) !== Number(user.tokenVersion || 0)) return false;
    if (payload.companyId && user.companyId !== payload.companyId) return false;
  }
  if (payload.sid) {
    const session = await prisma.mobileSession.findUnique({ where: { id: payload.sid } });
    if (!session || session.userId !== payload.sub) return false;
    if (session.revokedAt) return false;
    if (session.expiresAt <= new Date()) return false;
    if (session.deviceId) {
      const device = await prisma.mobileDevice.findUnique({ where: { id: session.deviceId } });
      if (!device || device.revokedAt) return false;
    }
    await prisma.mobileSession.update({
      where: { id: session.id },
      data: { lastSeenAt: new Date() },
    }).catch(() => null);
  }
  return true;
}

export function authMiddleware(req, res, next) {
  const token = getTokenFromRequest(req);

  if (!token) {
    req.user = null;
    return next();
  }

  let payload;
  try {
    payload = jwt.verify(token, getJwtSecret());
  } catch {
    req.user = null;
    return next();
  }

  Promise.resolve(sessionStillValid(payload))
    .then((ok) => {
      req.user = ok ? payload : null;
      next();
    })
    .catch(() => {
      req.user = null;
      next();
    });
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}
