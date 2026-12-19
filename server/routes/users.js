import express from 'express';
import { queryMaybeOne, queryOne, tryQuery, withTransaction } from '../config/database.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.js';
import { upload, handleUploadError } from '../middleware/upload.js';
import { PIN_SELECT_COLUMNS, transformPin } from '../utils/pins.js';

const router = express.Router();

const PUBLIC_FIELDS = 'id, username, first_name, last_name, avatar_url, bio, created_at';
const LIST_FIELDS = 'id, username, first_name, last_name, avatar_url, bio';
const UPDATED_FIELDS = 'id, email, username, first_name, last_name, avatar_url, bio, created_at';

const parsePagination = (query) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 50);
  return { page, limit, offset: (page - 1) * limit };
};

const sanitizeSearch = (value = '') =>
  String(value).replace(/[\\%,()]/g, ' ').trim().slice(0, 100);

const toIlikePattern = (value) => `%${String(value).replace(/[\\%_]/g, '\\$&')}%`;

const countRows = async (text, params) => {
  const { data, error } = await tryQuery(text, params);
  if (error) return 0;
  return data?.[0]?.count || 0;
};

// GET /api/users/search?q= - search people
router.get('/search', async (req, res) => {
  try {
    const query = sanitizeSearch(req.query.q);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 12, 1), 50);

    if (!query) return res.json({ users: [] });

    const { data, error } = await tryQuery(
      `SELECT ${LIST_FIELDS}
       FROM users
       WHERE username ILIKE $1 OR first_name ILIKE $1 OR last_name ILIKE $1
       LIMIT $2`,
      [toIlikePattern(query), limit]
    );

    if (error) {
      console.error('Search users error:', error.message);
      return res.status(500).json({ message: 'Failed to search users' });
    }

    res.json({ users: data || [] });
  } catch (error) {
    console.error('Search users error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/users/:id - public profile with counts and viewer follow state
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const { data: user, error } = await queryMaybeOne(
      `SELECT ${PUBLIC_FIELDS} FROM users WHERE id = $1`,
      [req.params.id]
    );

    if (error || !user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const [pinsCount, followersCount, followingCount, boardsCount] = await Promise.all([
      countRows('SELECT COUNT(*)::int AS count FROM pins WHERE user_id = $1', [user.id]),
      countRows('SELECT COUNT(*)::int AS count FROM user_follows WHERE following_id = $1', [
        user.id,
      ]),
      countRows('SELECT COUNT(*)::int AS count FROM user_follows WHERE follower_id = $1', [
        user.id,
      ]),
      countRows('SELECT COUNT(*)::int AS count FROM boards WHERE user_id = $1', [user.id]),
    ]);

    let isFollowing = false;
    if (req.user && req.user.id !== user.id) {
      const { data: follow } = await queryMaybeOne(
        'SELECT id FROM user_follows WHERE follower_id = $1 AND following_id = $2',
        [req.user.id, user.id]
      );
      isFollowing = Boolean(follow);
    }

    res.json({
      ...user,
      pins_count: pinsCount,
      followers_count: followersCount,
      following_count: followingCount,
      boards_count: boardsCount,
      is_following: isFollowing,
    });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/users/:id/pins - pins created by a user
router.get('/:id/pins', optionalAuth, async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);

    const { data: pins, error } = await tryQuery(
      `SELECT ${PIN_SELECT_COLUMNS}
       FROM pins p
       LEFT JOIN users u ON u.id = p.user_id
       WHERE p.user_id = $1
       ORDER BY p.created_at DESC
       LIMIT $2 OFFSET $3`,
      [req.params.id, limit, offset]
    );

    if (error) {
      console.error('Get user pins error:', error.message);
      return res.status(500).json({ message: 'Failed to fetch user pins' });
    }

    res.json({
      pins: (pins || []).map((pin) => transformPin(pin, req.user?.id)),
      page,
      hasMore: (pins || []).length === limit,
    });
  } catch (error) {
    console.error('Get user pins error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/users/:id/saved - own saved pins, including board information when available
router.get('/:id/saved', authenticateToken, async (req, res) => {
  try {
    if (req.params.id !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    const { page, limit, offset } = parsePagination(req.query);

    const { data: savedRows, error: saveError } = await tryQuery(
      `SELECT s.board_id,
              b.name AS board_name,
              ${PIN_SELECT_COLUMNS}
       FROM pin_saves s
       LEFT JOIN pins p ON p.id = s.pin_id
       LEFT JOIN users u ON u.id = p.user_id
       LEFT JOIN boards b ON b.id = s.board_id
       WHERE s.user_id = $1
       ORDER BY s.created_at DESC
       LIMIT $2 OFFSET $3`,
      [req.params.id, limit, offset]
    );

    if (saveError) {
      console.error('Get saved pins error:', saveError.message);
      return res.status(500).json({ message: 'Failed to fetch saved pins' });
    }

    const rows = savedRows || [];
    const pins = rows
      .map((row) => {
        if (!row.id) return null;
        const { board_id: boardId, board_name: boardName, ...pinRow } = row;
        return {
          ...transformPin(pinRow, req.user.id),
          board_id: boardId || null,
          board_name: boardName || null,
        };
      })
      .filter(Boolean);

    res.json({
      pins,
      page,
      hasMore: rows.length === limit,
    });
  } catch (error) {
    console.error('Get saved pins error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// PATCH /api/users/:id - edit own profile
router.patch('/:id', authenticateToken, async (req, res) => {
  try {
    if (req.params.id !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized to edit this profile' });
    }

    const updates = {};

    if (req.body?.first_name !== undefined) {
      const firstName = String(req.body.first_name).trim();
      if (!firstName) return res.status(400).json({ message: 'First name is required' });
      if (firstName.length > 50) {
        return res.status(400).json({ message: 'First name must be 50 characters or fewer' });
      }
      updates.first_name = firstName;
    }

    if (req.body?.last_name !== undefined) {
      const lastName = String(req.body.last_name).trim();
      if (!lastName) return res.status(400).json({ message: 'Last name is required' });
      if (lastName.length > 50) {
        return res.status(400).json({ message: 'Last name must be 50 characters or fewer' });
      }
      updates.last_name = lastName;
    }

    if (req.body?.username !== undefined) {
      const username = String(req.body.username).trim();
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
        return res.status(400).json({
          message: 'Username must be 3-20 characters (letters, numbers, underscores)',
        });
      }
      if (username !== req.user.username) {
        const { data: existing } = await queryMaybeOne(
          'SELECT id FROM users WHERE username = $1 AND id <> $2',
          [username, req.user.id]
        );
        if (existing) {
          return res.status(400).json({ message: 'Username already exists' });
        }
      }
      updates.username = username;
    }

    if (req.body?.bio !== undefined) {
      const bio = String(req.body.bio).trim();
      if (bio.length > 300) {
        return res.status(400).json({ message: 'Bio must be 300 characters or fewer' });
      }
      updates.bio = bio;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'No fields to update' });
    }

    const entries = Object.entries(updates);
    const setClauses = entries.map(([column], index) => `${column} = $${index + 1}`);
    const values = entries.map(([, value]) => value);
    const idPlaceholder = `$${values.length + 1}`;

    const { data: user, error } = await queryOne(
      `UPDATE users SET ${setClauses.join(', ')} WHERE id = ${idPlaceholder}
       RETURNING ${UPDATED_FIELDS}`,
      [...values, req.user.id]
    );

    if (error) {
      if (error.code === '23505') {
        return res.status(400).json({ message: 'Username already exists' });
      }
      console.error('Update profile error:', error.message);
      return res.status(500).json({ message: 'Failed to update profile' });
    }

    res.json({ user });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/users/:id/avatar - upload a new profile photo
router.post(
  '/:id/avatar',
  authenticateToken,
  upload.single('avatar'),
  handleUploadError,
  async (req, res) => {
    try {
      if (req.params.id !== req.user.id) {
        return res.status(403).json({ message: 'Not authorized to edit this profile' });
      }
      if (!req.file) {
        return res.status(400).json({ message: 'Avatar image is required' });
      }

      const { data: user, error } = await queryOne(
        `UPDATE users SET avatar_url = $1 WHERE id = $2
         RETURNING ${UPDATED_FIELDS}`,
        [req.file.path, req.user.id]
      );

      if (error) {
        console.error('Update avatar error:', error.message);
        return res.status(500).json({ message: 'Failed to update avatar' });
      }

      res.json({ user });
    } catch (error) {
      console.error('Update avatar error:', error);
      res.status(500).json({ message: 'Server error' });
    }
  }
);

// GET /api/users/:id/followers
router.get('/:id/followers', async (req, res) => {
  try {
    const { data: follows, error } = await tryQuery(
      'SELECT follower_id FROM user_follows WHERE following_id = $1 LIMIT 100',
      [req.params.id]
    );

    if (error) {
      return res.status(500).json({ message: 'Failed to fetch followers' });
    }
    const ids = (follows || []).map((follow) => follow.follower_id);
    if (ids.length === 0) return res.json({ users: [] });

    const { data: users, error: usersError } = await tryQuery(
      `SELECT ${LIST_FIELDS} FROM users WHERE id = ANY($1::uuid[])`,
      [ids]
    );

    if (usersError) {
      return res.status(500).json({ message: 'Failed to fetch followers' });
    }
    res.json({ users: users || [] });
  } catch (error) {
    console.error('Get followers error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/users/:id/following
router.get('/:id/following', async (req, res) => {
  try {
    const { data: follows, error } = await tryQuery(
      'SELECT following_id FROM user_follows WHERE follower_id = $1 LIMIT 100',
      [req.params.id]
    );

    if (error) {
      return res.status(500).json({ message: 'Failed to fetch following' });
    }
    const ids = (follows || []).map((follow) => follow.following_id);
    if (ids.length === 0) return res.json({ users: [] });

    const { data: users, error: usersError } = await tryQuery(
      `SELECT ${LIST_FIELDS} FROM users WHERE id = ANY($1::uuid[])`,
      [ids]
    );

    if (usersError) {
      return res.status(500).json({ message: 'Failed to fetch following' });
    }
    res.json({ users: users || [] });
  } catch (error) {
    console.error('Get following error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/users/:id/follow - toggle follow
router.post('/:id/follow', authenticateToken, async (req, res) => {
  try {
    const targetUserId = req.params.id;
    const currentUserId = req.user.id;

    if (targetUserId === currentUserId) {
      return res.status(400).json({ message: 'Cannot follow yourself' });
    }

    const { data: targetUser, error: userError } = await queryMaybeOne(
      'SELECT id FROM users WHERE id = $1',
      [targetUserId]
    );

    if (userError || !targetUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    let outcome;
    try {
      outcome = await withTransaction(async (client) => {
        let deleted;
        try {
          deleted = await client.query(
            'DELETE FROM user_follows WHERE follower_id = $1 AND following_id = $2 RETURNING id',
            [currentUserId, targetUserId]
          );
        } catch (error) {
          error.followAction = 'unfollow';
          throw error;
        }

        if (deleted.rowCount > 0) {
          return { message: 'User unfollowed', following: false };
        }

        try {
          await client.query(
            `INSERT INTO user_follows (follower_id, following_id)
             VALUES ($1, $2)
             ON CONFLICT (follower_id, following_id) DO NOTHING`,
            [currentUserId, targetUserId]
          );
        } catch (error) {
          error.followAction = 'follow';
          throw error;
        }

        return { message: 'User followed', following: true };
      });
    } catch (error) {
      if (error.followAction === 'unfollow') {
        return res.status(500).json({ message: 'Failed to unfollow user' });
      }
      if (error.followAction === 'follow') {
        return res.status(500).json({ message: 'Failed to follow user' });
      }
      throw error;
    }

    return res.json(outcome);
  } catch (error) {
    console.error('Follow user error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
