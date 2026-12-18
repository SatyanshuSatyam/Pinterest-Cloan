import express from 'express';
import { supabase } from '../config/database.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.js';
import { isMissingSchema, transformPin } from '../utils/pins.js';

const router = express.Router();

const OWNER_SELECT = `
  *,
  users!boards_user_id_fkey (
    id,
    username,
    first_name,
    last_name,
    avatar_url
  )
`;

const enrichBoards = async (boards) => {
  if (!boards.length) return boards;

  const boardIds = boards.map((board) => board.id);
  const { data: saves, error } = await supabase
    .from('pin_saves')
    .select('board_id, pins!pin_saves_pin_id_fkey (image_url)')
    .in('board_id', boardIds);

  if (error) {
    if (!isMissingSchema(error)) console.error('Board enrichment error:', error.message);
    return boards.map((board) => ({ ...board, pins_count: 0, cover_url: null }));
  }

  const counts = new Map();
  const covers = new Map();
  for (const save of saves || []) {
    if (!save.board_id) continue;
    counts.set(save.board_id, (counts.get(save.board_id) || 0) + 1);
    if (!covers.has(save.board_id) && save.pins?.image_url) {
      covers.set(save.board_id, save.pins.image_url);
    }
  }

  return boards.map((board) => ({
    ...board,
    pins_count: counts.get(board.id) || 0,
    cover_url: covers.get(board.id) || null,
  }));
};

// GET /api/boards/user/:userId - boards for a profile
router.get('/user/:userId', optionalAuth, async (req, res) => {
  try {
    const { data: user } = await supabase
      .from('users')
      .select('id')
      .eq('id', req.params.userId)
      .maybeSingle();

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const { data: boards, error } = await supabase
      .from('boards')
      .select(OWNER_SELECT)
      .eq('user_id', req.params.userId)
      .order('created_at', { ascending: false });

    if (error) {
      if (isMissingSchema(error)) {
        return res.json({ boards: [], enabled: false });
      }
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

    const { count } = await supabase
      .from('boards')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', req.user.id);

    if ((count || 0) >= 100) {
      return res.status(400).json({ message: 'You can create up to 100 boards' });
    }

    const { data: board, error } = await supabase
      .from('boards')
      .insert([
        {
          user_id: req.user.id,
          name,
          description,
          is_private: isPrivate,
        },
      ])
      .select(OWNER_SELECT)
      .single();

    if (error) {
      if (error.code === '23505') {
        return res.status(400).json({ message: 'You already have a board with that name' });
      }
      if (isMissingSchema(error)) {
        return res.status(503).json({
          message: 'Boards are not enabled yet. Apply the latest database migration.',
        });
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
    const { data: board, error } = await supabase
      .from('boards')
      .select(OWNER_SELECT)
      .eq('id', req.params.id)
      .maybeSingle();

    if (error) {
      if (isMissingSchema(error)) {
        return res.status(503).json({
          message: 'Boards are not enabled yet. Apply the latest database migration.',
        });
      }
      console.error('Get board error:', error.message);
      return res.status(500).json({ message: 'Failed to fetch board' });
    }
    if (!board) return res.status(404).json({ message: 'Board not found' });

    if (board.is_private && req.user?.id !== board.user_id) {
      return res.status(403).json({ message: 'This board is private' });
    }

    const { data: saves, error: savesError } = await supabase
      .from('pin_saves')
      .select(`
        pins!pin_saves_pin_id_fkey (
          *,
          users!pins_user_id_fkey (
            id,
            username,
            first_name,
            last_name,
            avatar_url
          ),
          pin_likes (user_id),
          pin_saves (user_id)
        )
      `)
      .eq('board_id', board.id)
      .order('created_at', { ascending: false });

    if (savesError) {
      console.error('Get board pins error:', savesError.message);
      return res.status(500).json({ message: 'Failed to fetch board Pins' });
    }

    const pins = (saves || [])
      .map((save) => save.pins)
      .filter(Boolean)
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
    const { data: board, error: boardError } = await supabase
      .from('boards')
      .select('id, user_id')
      .eq('id', req.params.id)
      .maybeSingle();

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

    const { data: updated, error } = await supabase
      .from('boards')
      .update(updates)
      .eq('id', req.params.id)
      .select(OWNER_SELECT)
      .single();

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
    const { data: board, error: boardError } = await supabase
      .from('boards')
      .select('id, user_id')
      .eq('id', req.params.id)
      .maybeSingle();

    if (boardError || !board) {
      return res.status(404).json({ message: 'Board not found' });
    }
    if (board.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized to delete this board' });
    }

    const { error } = await supabase.from('boards').delete().eq('id', req.params.id);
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
