import express from 'express';
import { queryMaybeOne, queryOne, tryQuery } from '../config/database.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.js';
import { PIN_SELECT_COLUMNS, transformPin } from '../utils/pins.js';

const router = express.Router();

const OWNER_SELECT = `
  b.*,
  CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object(
    'id', u.id,
    'username', u.username,
    'first_name', u.first_name,
    'last_name', u.last_name,
    'avatar_url', u.avatar_url
  ) END AS users
`;

const enrichBoards = async (boards) => {
  if (!boards.length) return boards;

  const boardIds = boards.map((board) => board.id);
  const { data: rows, error } = await tryQuery(
    `SELECT s.board_id,
            COUNT(*)::int AS pins_count,
            (ARRAY_AGG(p.image_url ORDER BY s.created_at ASC, s.id ASC)
              FILTER (WHERE p.image_url IS NOT NULL AND p.image_url <> ''))[1] AS cover_url
     FROM pin_saves s
     LEFT JOIN pins p ON p.id = s.pin_id
     WHERE s.board_id = ANY($1::uuid[])
     GROUP BY s.board_id`,
    [boardIds]
  );

  if (error) {
    console.error('Board enrichment error:', error.message);
    return boards.map((board) => ({ ...board, pins_count: 0, cover_url: null }));
  }

  const stats = new Map((rows || []).map((row) => [row.board_id, row]));
  return boards.map((board) => {
    const row = stats.get(board.id);
    return {
      ...board,
      pins_count: row?.pins_count || 0,
      cover_url: row?.cover_url || null,
    };
  });
};

// GET /api/boards/user/:userId - boards for a profile
router.get('/user/:userId', optionalAuth, async (req, res) => {
  try {
    const { data: user } = await queryMaybeOne('SELECT id FROM users WHERE id = $1', [
      req.params.userId,
    ]);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const { data: boards, error } = await tryQuery(
      `SELECT ${OWNER_SELECT}
       FROM boards b
       LEFT JOIN users u ON u.id = b.user_id
       WHERE b.user_id = $1
       ORDER BY b.created_at DESC`,
      [req.params.userId]
    );

    if (error) {
      console.error('Get boards error:', error.message);
      return res.status(500).json({ message: 'Failed to fetch boards' });
    }

    const isOwner = req.user?.id === req.params.userId;
    const visibleBoards = (boards || []).filter(
      (board) => !board.is_private || isOwner
    );

    res.json({ boards: await enrichBoards(visibleBoards), enabled: true });
  } catch (error) {
    console.error('Get user boards error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/boards - create a board
router.post('/', authenticateToken, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    const isPrivate = Boolean(req.body?.is_private);

    if (!name) return res.status(400).json({ message: 'Board name is required' });
    if (name.length > 50) {
      return res.status(400).json({ message: 'Board name must be 50 characters or fewer' });
    }
    if (description.length > 300) {
      return res.status(400).json({ message: 'Description must be 300 characters or fewer' });
    }

    const { data: countData } = await tryQuery(
      'SELECT COUNT(*)::int AS count FROM boards WHERE user_id = $1',
      [req.user.id]
    );
    const count = countData?.[0]?.count || 0;

    if (count >= 100) {
      return res.status(400).json({ message: 'You can create up to 100 boards' });
    }

    const { data: board, error } = await queryOne(
      `WITH inserted AS (
         INSERT INTO boards (user_id, name, description, is_private)
         VALUES ($1, $2, $3, $4)
         RETURNING *
       )
       SELECT ${OWNER_SELECT}
       FROM inserted b
       LEFT JOIN users u ON u.id = b.user_id`,
      [req.user.id, name, description, isPrivate]
    );

    if (error) {
      if (error.code === '23505') {
        return res.status(400).json({ message: 'You already have a board with that name' });
      }
      console.error('Create board error:', error.message);
      return res.status(500).json({ message: 'Failed to create board' });
    }

    res.status(201).json({ ...board, pins_count: 0, cover_url: null });
  } catch (error) {
    console.error('Create board error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/boards/:id - board details with its Pins
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const { data: board, error } = await queryMaybeOne(
      `SELECT ${OWNER_SELECT}
       FROM boards b
       LEFT JOIN users u ON u.id = b.user_id
       WHERE b.id = $1`,
      [req.params.id]
    );

    if (error) {
      console.error('Get board error:', error.message);
      return res.status(500).json({ message: 'Failed to fetch board' });
    }
    if (!board) return res.status(404).json({ message: 'Board not found' });

    if (board.is_private && req.user?.id !== board.user_id) {
      return res.status(403).json({ message: 'This board is private' });
    }

    const { data: saves, error: savesError } = await tryQuery(
      `SELECT ${PIN_SELECT_COLUMNS}
       FROM pin_saves s
       LEFT JOIN pins p ON p.id = s.pin_id
       LEFT JOIN users u ON u.id = p.user_id
       WHERE s.board_id = $1
       ORDER BY s.created_at DESC`,
      [board.id]
    );

    if (savesError) {
      console.error('Get board pins error:', savesError.message);
      return res.status(500).json({ message: 'Failed to fetch board Pins' });
    }

    const pins = (saves || [])
      .filter((row) => Boolean(row.id))
      .map((pin) => transformPin(pin, req.user?.id));

    res.json({
      board: {
        ...board,
        pins_count: pins.length,
        cover_url: pins[0]?.image_url || null,
      },
      pins,
    });
  } catch (error) {
    console.error('Get board error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// PATCH /api/boards/:id - edit own board
router.patch('/:id', authenticateToken, async (req, res) => {
  try {
    const { data: board, error: boardError } = await queryMaybeOne(
      'SELECT id, user_id FROM boards WHERE id = $1',
      [req.params.id]
    );

    if (boardError || !board) {
      return res.status(404).json({ message: 'Board not found' });
    }
    if (board.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized to edit this board' });
    }

    const updates = {};
    if (req.body?.name !== undefined) {
      const name = String(req.body.name).trim();
      if (!name) return res.status(400).json({ message: 'Board name cannot be empty' });
      if (name.length > 50) {
        return res.status(400).json({ message: 'Board name must be 50 characters or fewer' });
      }
      updates.name = name;
    }
    if (req.body?.description !== undefined) {
      const description = String(req.body.description).trim();
      if (description.length > 300) {
        return res.status(400).json({ message: 'Description must be 300 characters or fewer' });
      }
      updates.description = description;
    }
    if (req.body?.is_private !== undefined) {
      updates.is_private = Boolean(req.body.is_private);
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
         UPDATE boards SET ${setClauses.join(', ')} WHERE id = ${idPlaceholder}
         RETURNING *
       )
       SELECT ${OWNER_SELECT}
       FROM updated b
       LEFT JOIN users u ON u.id = b.user_id`,
      [...values, req.params.id]
    );

    if (error) {
      if (error.code === '23505') {
        return res.status(400).json({ message: 'You already have a board with that name' });
      }
      console.error('Update board error:', error.message);
      return res.status(500).json({ message: 'Failed to update board' });
    }

    const enriched = await enrichBoards([updated]);
    res.json(enriched[0]);
  } catch (error) {
    console.error('Update board error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// DELETE /api/boards/:id - delete own board (Pins stay saved)
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const { data: board, error: boardError } = await queryMaybeOne(
      'SELECT id, user_id FROM boards WHERE id = $1',
      [req.params.id]
    );

    if (boardError || !board) {
      return res.status(404).json({ message: 'Board not found' });
    }
    if (board.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized to delete this board' });
    }

    const { error } = await tryQuery('DELETE FROM boards WHERE id = $1', [req.params.id]);
    if (error) {
      console.error('Delete board error:', error.message);
      return res.status(500).json({ message: 'Failed to delete board' });
    }

    res.json({ message: 'Board deleted successfully' });
  } catch (error) {
    console.error('Delete board error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
