import { pool } from '../config/database.js';

// All pin queries select through this fixed fragment so the embedded shapes
// match the previous PostgREST selection:
//   p.*, users (object), pin_likes ([{ user_id }]), pin_saves ([{ user_id }])
export const PIN_SELECT_COLUMNS = `
  p.*,
  CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object(
    'id', u.id,
    'username', u.username,
    'first_name', u.first_name,
    'last_name', u.last_name,
    'avatar_url', u.avatar_url
  ) END AS users,
  COALESCE((
    SELECT json_agg(json_build_object('user_id', pl.user_id) ORDER BY pl.created_at ASC, pl.id ASC)
    FROM pin_likes pl
    WHERE pl.pin_id = p.id
  ), '[]'::json) AS pin_likes,
  COALESCE((
    SELECT json_agg(json_build_object('user_id', ps.user_id) ORDER BY ps.created_at ASC, ps.id ASC)
    FROM pin_saves ps
    WHERE ps.pin_id = p.id
  ), '[]'::json) AS pin_saves
`;

export const transformPin = (pin, userId) => {
  if (!pin) return pin;
  const likes = Array.isArray(pin.pin_likes) ? pin.pin_likes : [];
  const saves = Array.isArray(pin.pin_saves) ? pin.pin_saves : [];
  const { pin_likes: _likes, pin_saves: _saves, ...rest } = pin;

  return {
    ...rest,
    likes_count: likes.length,
    saves_count: saves.length,
    liked: userId ? likes.some((like) => like.user_id === userId) : false,
    saved: userId ? saves.some((save) => save.user_id === userId) : false,
  };
};

export const transformPins = (pins, userId) =>
  (pins || []).map((pin) => transformPin(pin, userId));

export const getCommentsCount = async (pinId, executor = pool) => {
  try {
    const result = await executor.query(
      'SELECT COUNT(*)::int AS count FROM comments WHERE pin_id = $1',
      [pinId]
    );
    return result.rows[0]?.count || 0;
  } catch {
    return 0;
  }
};

export const getOrCreateDefaultBoard = async (userId, executor = pool) => {
  try {
    const existing = await executor.query(
      'SELECT id FROM boards WHERE user_id = $1 AND name = $2 LIMIT 1',
      [userId, 'Quick saves']
    );
    if (existing.rows[0]) return existing.rows[0];

    const created = await executor.query(
      `INSERT INTO boards (user_id, name, description)
       VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [userId, 'Quick saves', 'Pins you save quickly']
    );
    if (created.rows[0]) return created.rows[0];

    const raced = await executor.query(
      'SELECT id FROM boards WHERE user_id = $1 AND name = $2 LIMIT 1',
      [userId, 'Quick saves']
    );
    return raced.rows[0] || null;
  } catch (error) {
    console.error('Default board error:', error.message);
    return null;
  }
};

export const getUserIdFromReq = (req) => req.user?.id || null;
