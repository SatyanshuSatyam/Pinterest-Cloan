import jwt from 'jsonwebtoken';
import { queryMaybeOne } from '../config/database.js';

const AUTH_USER_COLUMNS =
  'id, email, username, first_name, last_name, avatar_url, bio, created_at, updated_at';

const getToken = (req) => {
  const authHeader = req.headers.authorization || req.headers['authorization'];
  if (!authHeader) return null;
  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return null;
  return parts[1];
};

const resolveUser = async (token) => {
  if (!token) return null;
  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  const { data: user, error } = await queryMaybeOne(
    `SELECT ${AUTH_USER_COLUMNS} FROM users WHERE id = $1`,
    [decoded.userId]
  );

  if (error || !user) return null;
  return user;
};

// Requires a valid token. Returns 401 so the frontend clears stale sessions.
export const authenticateToken = async (req, res, next) => {
  try {
    const token = getToken(req);
    if (!token) {
      return res.status(401).json({ message: 'Access token required' });
    }

    const user = await resolveUser(token);
    if (!user) {
      return res.status(401).json({ message: 'Invalid or expired token' });
    }

    req.user = user;
    return next();
  } catch (error) {
    console.error('Auth middleware error:', error.message);
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
};

// Populates req.user when a valid token is present, otherwise continues as guest.
export const optionalAuth = async (req, res, next) => {
  try {
    const token = getToken(req);
    if (token) {
      const user = await resolveUser(token);
      if (user) req.user = user;
    }
  } catch {
    // Ignore invalid tokens for public endpoints.
  }
  return next();
};
