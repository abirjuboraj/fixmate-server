import { createRemoteJWKSet, jwtVerify } from 'jose';
import ApiError from '../utils/ApiError.js';

const authBaseUrl = (
  process.env.CLIENT_ORIGIN?.split(',')[0]?.trim() ||
  'http://localhost:3000'
).replace(/\/+$/, '');

const JWKS = createRemoteJWKSet(new URL(`${authBaseUrl}/api/auth/jwks`));


const resolveUserFromToken = async (req) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return null;
  }

  try {

    const { payload } = await jwtVerify(token, JWKS);

    if (!payload?.email) {
      return null;
    }

    const userId = payload.sub || payload.id;

    return {
      id: userId,
      _id: userId,
      name: payload.name || 'User',
      email: payload.email,
      role: payload.role || 'customer',
      image: payload.image ?? null,
    };
  } catch {
    return null;
  }
};

export const verifyToken = async (req, res, next) => {
  try {
    const user = await resolveUserFromToken(req);

    if (!user) {
      return next(new ApiError(401, 'Unauthorized'));
    }

    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
};

export const optionalAuth = async (req, res, next) => {
  try {
    const user = await resolveUserFromToken(req);

    if (user) {
      req.user = user;
    }

    return next();
  } catch (error) {
    return next(error);
  }
};

/**
 * @param {string} role - 'customer' | 'technician' | 'admin'
 */
const requireRole = (role) => {
  return (req, res, next) => {
    if (req.user?.role !== role) {
      return next(new ApiError(403, 'Forbidden'));
    }

    return next();
  };
};

export const verifyTechnician = requireRole('technician');
export const verifyCustomer = requireRole('customer');
export const verifyAdmin = requireRole('admin');

export default {
  verifyToken,
  optionalAuth,
  verifyCustomer,
  verifyTechnician,
  verifyAdmin,
};
