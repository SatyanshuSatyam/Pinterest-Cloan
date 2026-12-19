import express from 'express';
import { queryMaybeOne, queryOne, tryQuery, withTransaction } from '../config/database.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.js';
import { upload, handleUploadError } from '../middleware/upload.js';
import cloudinary from '../config/cloudinary.js';
import {
  PIN_SELECT_COLUMNS,
  transformPin,
  transformPins,
  getCommentsCount,
  getOrCreateDefaultBoard,
} from '../utils/pins.js';

const router = express.Router();

const CATEGORIES = [
  'general',
  'art',
  'food',
  'travel',
  'fashion',
  'home',
  'nature',
  'photography',
  'design',
  'technology',
];

const parsePagination = (query) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 50);
  return { page, limit, offset: (page - 1) * limit };
};

const sanitizeSearch = (value = '') =>
  String(value).replace(/[\\%,()]/g, ' ').trim().slice(0, 100);

const toIlikePattern = (value) => `%${String(value).replace(/[\\%_]/g, '\\$&')}%`;

const normalizeLink = (value = '') => {
  const link = String(value).trim();
  if (!link) return '';
  return /^https?:\/\//i.test(link) ? link : `https://${link}`;
};

const isValidUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

const destroyCloudinaryAsset = async (imageUrl) => {
  if (!imageUrl || !imageUrl.includes('/upload/')) return;
  try {
    const path = imageUrl.split('/upload/')[1];
    if (!path) return;
    const withoutVersion = path.replace(/^v\d+\//, '');
    const publicId = withoutVersion.replace(/\.[^/.]+$/, '');
    await cloudinary.uploader.destroy(publicId);
  } catch (error) {
    console.error('Cloudinary cleanup error:', error.message);
  }
};

// GET /api/pins - paginated feed with optional search, category and following filter
router.get('/', optionalAuth, async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const search = sanitizeSearch(req.query.search);
    const category = String(req.query.category || '').trim();
    const feed = String(req.query.feed || '').trim();
    const exclude = String(req.query.exclude || '').trim();

    const whereClauses = [];
    const params = [];

    if (search) {
      params.push(toIlikePattern(search));
      const placeholder = `$${params.length}`;
      whereClauses.push(`(p.title ILIKE ${placeholder} OR p.description ILIKE ${placeholder})`);
    }
    if (category) {
      params.push(category);
      whereClauses.push(`p.category = $${params.length}`);
    }
    if (exclude) {
      params.push(exclude);
      whereClauses.push(`p.id <> $${params.length}::uuid`);
    }

    if (feed === 'following') {
      if (!req.user) {
        return res.json({ pins: [], page, hasMore: false });
      }

      const { data: follows, error: followError } = await tryQuery(
        'SELECT following_id FROM user_follows WHERE follower_id = $1',
        [req.user.id]
      );

      if (followError) {
        console.error('Following feed error:', followError.message);
        return res.status(500).json({ message: 'Failed to load following feed' });
      }

      const followingIds = (follows || []).map((follow) => follow.following_id);
      if (followingIds.length === 0) {
        return res.json({ pins: [], page, hasMore: false });
      }
      params.push(followingIds);
      whereClauses.push(`p.user_id = ANY($${params.length}::uuid[])`);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    params.push(limit, offset);
    const limitPlaceholder = `$${params.length - 1}`;
    const offsetPlaceholder = `$${params.length}`;

    const { data: pins, error } = await tryQuery(
      `SELECT ${PIN_SELECT_COLUMNS}
       FROM pins p
       LEFT JOIN users u ON u.id = p.user_id
       ${whereSql}
       ORDER BY p.created_at DESC
       LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`,
      params
    );

    if (error) {
      console.error('Get pins error:', error.message);
      return res.status(500).json({ message: 'Failed to fetch pins' });
    }

    res.json({
      pins: transformPins(pins, req.user?.id),
      page,
      hasMore: (pins || []).length === limit,
    });
  } catch (error) {
    console.error('Get pins error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/pins/:id/related - Pins from the same category
router.get('/:id/related', optionalAuth, async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 12, 1), 24);

    const { data: pin, error: pinError } = await queryMaybeOne(
      'SELECT id, category FROM pins WHERE id = $1',
      [req.params.id]
    );

    if (pinError || !pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }

    let related = [];
    if (pin.category) {
      const { data, error } = await tryQuery(
        `SELECT ${PIN_SELECT_COLUMNS}
         FROM pins p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE p.category = $1 AND p.id <> $2
         ORDER BY p.created_at DESC
         LIMIT $3`,
        [pin.category, pin.id, limit]
      );

      if (error) {
        console.error('Related pins error:', error.message);
        return res.status(500).json({ message: 'Failed to fetch related pins' });
      }
      related = data || [];
    }

    if (related.length < limit) {
      const excludeIds = [pin.id, ...related.map((item) => item.id)];
      const { data: extra } = await tryQuery(
        `SELECT ${PIN_SELECT_COLUMNS}
         FROM pins p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE NOT (p.id = ANY($1::uuid[]))
         ORDER BY p.created_at DESC
         LIMIT $2`,
        [excludeIds, limit - related.length]
      );

      if (extra) related = [...related, ...extra];
    }

    res.json({ pins: transformPins(related, req.user?.id) });
  } catch (error) {
    console.error('Related pins error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/pins/:id - single pin with counts and viewer state
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const { data: pin, error } = await queryMaybeOne(
      `SELECT ${PIN_SELECT_COLUMNS}
       FROM pins p
       LEFT JOIN users u ON u.id = p.user_id
       WHERE p.id = $1`,
      [req.params.id]
    );

    if (error || !pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }

    const pinWithDetails = transformPin(pin, req.user?.id);
    pinWithDetails.comments_count = await getCommentsCount(pin.id);
    pinWithDetails.author_is_following = false;

    if (req.user && req.user.id !== pin.user_id) {
      const { data: follow } = await queryMaybeOne(
        'SELECT id FROM user_follows WHERE follower_id = $1 AND following_id = $2',
        [req.user.id, pin.user_id]
      );
      pinWithDetails.author_is_following = Boolean(follow);
    }

    res.json(pinWithDetails);
  } catch (error) {
    console.error('Get pin error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/pins - create a new pin
router.post(
  '/',
  authenticateToken,
  upload.single('image'),
  handleUploadError,
  async (req, res) => {
    try {
      const { title, description, link, category } = req.body;

      if (!title || !String(title).trim() || !req.file) {
        return res.status(400).json({ message: 'Title and image are required' });
      }
      if (String(title).trim().length > 100) {
        return res.status(400).json({ message: 'Title must be 100 characters or fewer' });
      }
      if (String(description || '').length > 500) {
        return res.status(400).json({ message: 'Description must be 500 characters or fewer' });
      }

      const normalizedLink = normalizeLink(link);
      if (normalizedLink && !isValidUrl(normalizedLink)) {
        return res.status(400).json({ message: 'Destination link must be a valid URL' });
      }

      const safeCategory = CATEGORIES.includes(category) ? category : 'general';

      const { data: pin, error } = await queryOne(
        `WITH inserted AS (
           INSERT INTO pins (title, description, link, category, image_url, user_id)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING *
         )
         SELECT ${PIN_SELECT_COLUMNS}
         FROM inserted p
         LEFT JOIN users u ON u.id = p.user_id`,
        [
          String(title).trim(),
          String(description || '').trim(),
          normalizedLink,
          safeCategory,
          req.file.path,
          req.user.id,
        ]
      );

      if (error) {
        console.error('Create pin error:', error.message);
        await destroyCloudinaryAsset(req.file.path);
        return res.status(500).json({ message: 'Failed to create pin' });
      }

      res.status(201).json({
        message: 'Pin created successfully',
        pin: transformPin(pin, req.user.id),
      });
    } catch (error) {
      console.error('Create pin error:', error);
      if (req.file?.path) await destroyCloudinaryAsset(req.file.path);
      res.status(500).json({ message: 'Server error' });
    }
  }
);

// PATCH /api/pins/:id - edit own pin details
router.patch('/:id', authenticateToken, async (req, res) => {
  try {
    const { data: pin, error: pinError } = await queryMaybeOne(
      'SELECT id, user_id FROM pins WHERE id = $1',
      [req.params.id]
    );

    if (pinError || !pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }
    if (pin.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized to edit this pin' });
    }

    const { title, description, link, category } = req.body;
    const updates = {};

    if (title !== undefined) {
      const trimmed = String(title).trim();
      if (!trimmed) return res.status(400).json({ message: 'Title cannot be empty' });
      if (trimmed.length > 100) {
        return res.status(400).json({ message: 'Title must be 100 characters or fewer' });
      }
      updates.title = trimmed;
    }

    if (description !== undefined) {
      if (String(description).length > 500) {
        return res.status(400).json({ message: 'Description must be 500 characters or fewer' });
      }
      updates.description = String(description).trim();
    }

    if (link !== undefined) {
      const normalizedLink = normalizeLink(link);
      if (normalizedLink && !isValidUrl(normalizedLink)) {
        return res.status(400).json({ message: 'Destination link must be a valid URL' });
      }
      updates.link = normalizedLink;
    }

    if (category !== undefined) {
      if (!CATEGORIES.includes(category)) {
        return res.status(400).json({ message: 'Invalid category' });
      }
      updates.category = category;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'No fields to update' });
    }

    const entries = Object.entries(updates);
    const setClauses = entries.map(([column], index) => `${column} = $${index + 1}`);
    const values = entries.map(([, value]) => value);
    const idPlaceholder = `$${values.length + 1}`;

    const { data: updated, error } = await queryOne(
      `WITH updated AS (
         UPDATE pins SET ${setClauses.join(', ')} WHERE id = ${idPlaceholder}
         RETURNING *
       )
       SELECT ${PIN_SELECT_COLUMNS}
       FROM updated p
       LEFT JOIN users u ON u.id = p.user_id`,
      [...values, req.params.id]
    );

    if (error) {
      console.error('Update pin error:', error.message);
      return res.status(500).json({ message: 'Failed to update pin' });
    }

    res.json(transformPin(updated, req.user.id));
  } catch (error) {
    console.error('Update pin error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// DELETE /api/pins/:id - delete own pin
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const { data: pin, error: pinError } = await queryMaybeOne(
      'SELECT id, user_id, image_url FROM pins WHERE id = $1',
      [req.params.id]
    );

    if (pinError || !pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }
    if (pin.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized to delete this pin' });
    }

    const { error } = await tryQuery('DELETE FROM pins WHERE id = $1', [req.params.id]);
    if (error) {
      console.error('Delete pin error:', error.message);
      return res.status(500).json({ message: 'Failed to delete pin' });
    }

    await destroyCloudinaryAsset(pin.image_url);
    res.json({ message: 'Pin deleted successfully' });
  } catch (error) {
    console.error('Delete pin error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/pins/:id/like - toggle like
router.post('/:id/like', authenticateToken, async (req, res) => {
  try {
    const pinId = req.params.id;
    const userId = req.user.id;

    const { data: pin, error: pinError } = await queryMaybeOne(
      'SELECT id FROM pins WHERE id = $1',
      [pinId]
    );

    if (pinError || !pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }

    let outcome;
    try {
      outcome = await withTransaction(async (client) => {
        let deleted;
        try {
          deleted = await client.query(
            'DELETE FROM pin_likes WHERE pin_id = $1 AND user_id = $2 RETURNING id',
            [pinId, userId]
          );
        } catch (error) {
          error.likeAction = 'unlike';
          throw error;
        }

        const existingLike = deleted.rowCount > 0;
        if (!existingLike) {
          try {
            await client.query(
              `INSERT INTO pin_likes (pin_id, user_id)
               VALUES ($1, $2)
               ON CONFLICT (pin_id, user_id) DO NOTHING`,
              [pinId, userId]
            );
          } catch (error) {
            error.likeAction = 'like';
            throw error;
          }
        }

        const countResult = await client.query(
          'SELECT COUNT(*)::int AS count FROM pin_likes WHERE pin_id = $1',
          [pinId]
        );
        const likesCount = countResult.rows[0]?.count || 0;

        return {
          message: existingLike ? 'Pin unliked' : 'Pin liked',
          liked: !existingLike,
          likes_count: likesCount,
        };
      });
    } catch (error) {
      if (error.likeAction === 'unlike') {
        return res.status(500).json({ message: 'Failed to unlike pin' });
      }
      if (error.likeAction === 'like') {
        return res.status(500).json({ message: 'Failed to like pin' });
      }
      throw error;
    }

    res.json(outcome);
  } catch (error) {
    console.error('Like pin error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/pins/:id/save - save to a board, or toggle quick save when no boardId is sent
router.post('/:id/save', authenticateToken, async (req, res) => {
  try {
    const pinId = req.params.id;
    const userId = req.user.id;
    const boardId = req.body?.boardId ? String(req.body.boardId) : null;

    const { data: pin, error: pinError } = await queryMaybeOne(
      'SELECT id FROM pins WHERE id = $1',
      [pinId]
    );

    if (pinError || !pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }

    if (boardId) {
      const { data: board, error: boardError } = await queryMaybeOne(
        'SELECT id, user_id FROM boards WHERE id = $1',
        [boardId]
      );

      if (boardError) {
        console.error('Save pin board lookup error:', boardError.message);
        return res.status(500).json({ message: 'Failed to verify board' });
      }
      if (!board) return res.status(404).json({ message: 'Board not found' });
      if (board.user_id !== userId) {
        return res.status(403).json({ message: 'Not authorized to use this board' });
      }

      try {
        await withTransaction(async (client) => {
          const existing = await client.query(
            'SELECT id FROM pin_saves WHERE pin_id = $1 AND user_id = $2 FOR UPDATE',
            [pinId, userId]
          );

          if (existing.rows[0]) {
            try {
              await client.query('UPDATE pin_saves SET board_id = $1 WHERE id = $2', [
                boardId,
                existing.rows[0].id,
              ]);
            } catch (error) {
              error.saveAction = 'move';
              throw error;
            }
          } else {
            try {
              await client.query(
                `INSERT INTO pin_saves (pin_id, user_id, board_id)
                 VALUES ($1, $2, $3)
                 ON CONFLICT (pin_id, user_id) DO UPDATE SET board_id = EXCLUDED.board_id`,
                [pinId, userId, boardId]
              );
            } catch (error) {
              error.saveAction = 'save-board';
              throw error;
            }
          }
        });
      } catch (error) {
        if (error.saveAction === 'move') {
          return res.status(500).json({ message: 'Failed to move pin to board' });
        }
        if (error.saveAction === 'save-board') {
          return res.status(500).json({ message: 'Failed to save pin to board' });
        }
        throw error;
      }

      return res.json({ message: 'Pin saved to board', saved: true, boardId });
    }

    // No boardId: toggle quick save
    let outcome;
    try {
      outcome = await withTransaction(async (client) => {
        let deleted;
        try {
          deleted = await client.query(
            'DELETE FROM pin_saves WHERE pin_id = $1 AND user_id = $2 RETURNING id',
            [pinId, userId]
          );
        } catch (error) {
          error.saveAction = 'unsave';
          throw error;
        }

        if (deleted.rowCount > 0) {
          return { kind: 'removed' };
        }

        const defaultBoard = await getOrCreateDefaultBoard(userId, client);
        const defaultBoardId = defaultBoard?.id || null;

        try {
          await client.query(
            `INSERT INTO pin_saves (pin_id, user_id, board_id)
             VALUES ($1, $2, $3)
             ON CONFLICT (pin_id, user_id) DO NOTHING`,
            [pinId, userId, defaultBoardId]
          );
        } catch (error) {
          error.saveAction = 'save';
          throw error;
        }

        return { kind: 'saved', boardId: defaultBoardId };
      });
    } catch (error) {
      if (error.saveAction === 'unsave') {
        return res.status(500).json({ message: 'Failed to unsave pin' });
      }
      if (error.saveAction === 'save') {
        return res.status(500).json({ message: 'Failed to save pin' });
      }
      throw error;
    }

    if (outcome.kind === 'removed') {
      return res.json({ message: 'Pin unsaved', saved: false, boardId: null });
    }
    return res.json({
      message: 'Pin saved',
      saved: true,
      boardId: outcome.boardId || null,
    });
  } catch (error) {
    console.error('Save pin error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/pins/:id/comments
router.get('/:id/comments', async (req, res) => {
  try {
    const { data: pin } = await queryMaybeOne('SELECT id FROM pins WHERE id = $1', [
      req.params.id,
    ]);

    if (!pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }

    const { data: comments, error } = await tryQuery(
      `SELECT c.*,
              CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object(
                'id', u.id,
                'username', u.username,
                'first_name', u.first_name,
                'last_name', u.last_name,
                'avatar_url', u.avatar_url
              ) END AS users
       FROM comments c
       LEFT JOIN users u ON u.id = c.user_id
       WHERE c.pin_id = $1
       ORDER BY c.created_at ASC`,
      [req.params.id]
    );

    if (error) {
      console.error('Get comments error:', error.message);
      return res.status(500).json({ message: 'Failed to load comments' });
    }

    res.json({ comments: comments || [], enabled: true });
  } catch (error) {
    console.error('Get pin comments error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/pins/:id/comments
router.post('/:id/comments', authenticateToken, async (req, res) => {
  try {
    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ message: 'Comment cannot be empty' });
    }
    if (text.length > 500) {
      return res.status(400).json({ message: 'Comment must be 500 characters or fewer' });
    }

    const { data: pin } = await queryMaybeOne('SELECT id FROM pins WHERE id = $1', [
      req.params.id,
    ]);

    if (!pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }

    const { data: comment, error } = await queryOne(
      `WITH inserted AS (
         INSERT INTO comments (pin_id, user_id, text)
         VALUES ($1, $2, $3)
         RETURNING *
       )
       SELECT inserted.*,
              CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object(
                'id', u.id,
                'username', u.username,
                'first_name', u.first_name,
                'last_name', u.last_name,
                'avatar_url', u.avatar_url
              ) END AS users
       FROM inserted
       LEFT JOIN users u ON u.id = inserted.user_id`,
      [req.params.id, req.user.id, text]
    );

    if (error) {
      console.error('Create comment error:', error.message);
      return res.status(500).json({ message: 'Failed to post comment' });
    }

    res.status(201).json(comment);
  } catch (error) {
    console.error('Create comment error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// DELETE /api/pins/:pinId/comments/:commentId
router.delete('/:pinId/comments/:commentId', authenticateToken, async (req, res) => {
  try {
    const { data: comment, error: commentError } = await queryMaybeOne(
      'SELECT id, user_id, pin_id FROM comments WHERE id = $1',
      [req.params.commentId]
    );

    if (commentError || !comment) {
      return res.status(404).json({ message: 'Comment not found' });
    }

    const { data: pin } = await queryMaybeOne('SELECT user_id FROM pins WHERE id = $1', [
      comment.pin_id,
    ]);

    const canDelete = comment.user_id === req.user.id || pin?.user_id === req.user.id;
    if (!canDelete) {
      return res.status(403).json({ message: 'Not authorized to delete this comment' });
    }

    const { error } = await tryQuery('DELETE FROM comments WHERE id = $1', [comment.id]);
    if (error) {
      console.error('Delete comment error:', error.message);
      return res.status(500).json({ message: 'Failed to delete comment' });
    }

    res.json({ message: 'Comment deleted' });
  } catch (error) {
    console.error('Delete comment error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
