import express from 'express';
import { supabase } from '../config/database.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.js';
import { upload, handleUploadError } from '../middleware/upload.js';
import cloudinary from '../config/cloudinary.js';
import {
  PIN_SELECT,
  transformPin,
  transformPins,
  isMissingSchema,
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

    let query = supabase
      .from('pins')
      .select(PIN_SELECT)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (search) {
      query = query.or(`title.ilike.%${search}%,description.ilike.%${search}%`);
    }
    if (category) {
      query = query.eq('category', category);
    }
    if (exclude) {
      query = query.neq('id', exclude);
    }

    if (feed === 'following') {
      if (!req.user) {
        return res.json({ pins: [], page, hasMore: false });
      }

      const { data: follows, error: followError } = await supabase
        .from('user_follows')
        .select('following_id')
        .eq('follower_id', req.user.id);

      if (followError) {
        console.error('Following feed error:', followError.message);
        return res.status(500).json({ message: 'Failed to load following feed' });
      }

      const followingIds = (follows || []).map((follow) => follow.following_id);
      if (followingIds.length === 0) {
        return res.json({ pins: [], page, hasMore: false });
      }
      query = query.in('user_id', followingIds);
    }

    const { data: pins, error } = await query;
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

    const { data: pin, error: pinError } = await supabase
      .from('pins')
      .select('id, category')
      .eq('id', req.params.id)
      .maybeSingle();

    if (pinError || !pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }

    let related = [];
    if (pin.category) {
      const { data, error } = await supabase
        .from('pins')
        .select(PIN_SELECT)
        .eq('category', pin.category)
        .neq('id', pin.id)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        console.error('Related pins error:', error.message);
        return res.status(500).json({ message: 'Failed to fetch related pins' });
      }
      related = data || [];
    }

    if (related.length < limit) {
      const excludeIds = [pin.id, ...related.map((item) => item.id)];
      const { data: extra } = await supabase
        .from('pins')
        .select(PIN_SELECT)
        .not('id', 'in', `(${excludeIds.join(',')})`)
        .order('created_at', { ascending: false })
        .limit(limit - related.length);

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
    const { data: pin, error } = await supabase
      .from('pins')
      .select(PIN_SELECT)
      .eq('id', req.params.id)
      .maybeSingle();

    if (error || !pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }

    const pinWithDetails = transformPin(pin, req.user?.id);
    pinWithDetails.comments_count = await getCommentsCount(pin.id);
    pinWithDetails.author_is_following = false;

    if (req.user && req.user.id !== pin.user_id) {
      const { data: follow } = await supabase
        .from('user_follows')
        .select('id')
        .eq('follower_id', req.user.id)
        .eq('following_id', pin.user_id)
        .maybeSingle();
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

      const { data: pin, error } = await supabase
        .from('pins')
        .insert([
          {
            title: String(title).trim(),
            description: String(description || '').trim(),
            link: normalizedLink,
            category: safeCategory,
            image_url: req.file.path,
            user_id: req.user.id,
          },
        ])
        .select(PIN_SELECT)
        .single();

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
    const { data: pin, error: pinError } = await supabase
      .from('pins')
      .select('id, user_id')
      .eq('id', req.params.id)
      .maybeSingle();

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

    const { data: updated, error } = await supabase
      .from('pins')
      .update(updates)
      .eq('id', req.params.id)
      .select(PIN_SELECT)
      .single();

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
    const { data: pin, error: pinError } = await supabase
      .from('pins')
      .select('id, user_id, image_url')
      .eq('id', req.params.id)
      .maybeSingle();

    if (pinError || !pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }
    if (pin.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized to delete this pin' });
    }

    const { error } = await supabase.from('pins').delete().eq('id', req.params.id);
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

    const { data: pin, error: pinError } = await supabase
      .from('pins')
      .select('id')
      .eq('id', pinId)
      .maybeSingle();

    if (pinError || !pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }

    const { data: existingLike } = await supabase
      .from('pin_likes')
      .select('id')
      .eq('pin_id', pinId)
      .eq('user_id', userId)
      .maybeSingle();

    if (existingLike) {
      const { error } = await supabase
        .from('pin_likes')
        .delete()
        .eq('pin_id', pinId)
        .eq('user_id', userId);
      if (error) return res.status(500).json({ message: 'Failed to unlike pin' });
    } else {
      const { error } = await supabase
        .from('pin_likes')
        .insert([{ pin_id: pinId, user_id: userId }]);
      if (error) return res.status(500).json({ message: 'Failed to like pin' });
    }

    const { count } = await supabase
      .from('pin_likes')
      .select('*', { count: 'exact', head: true })
      .eq('pin_id', pinId);

    res.json({
      message: existingLike ? 'Pin unliked' : 'Pin liked',
      liked: !existingLike,
      likes_count: count ?? 0,
    });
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

    const { data: pin, error: pinError } = await supabase
      .from('pins')
      .select('id')
      .eq('id', pinId)
      .maybeSingle();

    if (pinError || !pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }

    if (boardId) {
      const { data: board, error: boardError } = await supabase
        .from('boards')
        .select('id, user_id')
        .eq('id', boardId)
        .maybeSingle();

      if (boardError) {
        if (isMissingSchema(boardError)) {
          return res.status(503).json({
            message: 'Boards are not enabled yet. Apply the latest database migration.',
          });
        }
        return res.status(500).json({ message: 'Failed to verify board' });
      }
      if (!board) return res.status(404).json({ message: 'Board not found' });
      if (board.user_id !== userId) {
        return res.status(403).json({ message: 'Not authorized to use this board' });
      }
    }

    const { data: existingSave } = await supabase
      .from('pin_saves')
      .select('id')
      .eq('pin_id', pinId)
      .eq('user_id', userId)
      .maybeSingle();

    if (boardId) {
      if (existingSave) {
        const { error } = await supabase
          .from('pin_saves')
          .update({ board_id: boardId })
          .eq('id', existingSave.id);
        if (error) {
          if (isMissingSchema(error)) {
            return res.status(503).json({
              message: 'Boards are not enabled yet. Apply the latest database migration.',
            });
          }
          return res.status(500).json({ message: 'Failed to move pin to board' });
        }
      } else {
        const { error } = await supabase
          .from('pin_saves')
          .insert([{ pin_id: pinId, user_id: userId, board_id: boardId }]);
        if (error) {
          if (isMissingSchema(error)) {
            return res.status(503).json({
              message: 'Boards are not enabled yet. Apply the latest database migration.',
            });
          }
          return res.status(500).json({ message: 'Failed to save pin to board' });
        }
      }

      return res.json({ message: 'Pin saved to board', saved: true, boardId });
    }

    // No boardId: toggle quick save
    if (existingSave) {
      const { error } = await supabase
        .from('pin_saves')
        .delete()
        .eq('pin_id', pinId)
        .eq('user_id', userId);
      if (error) return res.status(500).json({ message: 'Failed to unsave pin' });
      return res.json({ message: 'Pin unsaved', saved: false, boardId: null });
    }

    const defaultBoard = await getOrCreateDefaultBoard(userId);
    const payload = { pin_id: pinId, user_id: userId };
    if (defaultBoard?.id) payload.board_id = defaultBoard.id;

    let { error } = await supabase.from('pin_saves').insert([payload]);
    if (error && defaultBoard?.id && isMissingSchema(error)) {
      // Migration not applied yet: fall back to a plain save.
      const retry = await supabase
        .from('pin_saves')
        .insert([{ pin_id: pinId, user_id: userId }]);
      error = retry.error;
    }
    if (error) return res.status(500).json({ message: 'Failed to save pin' });

    res.json({
      message: 'Pin saved',
      saved: true,
      boardId: defaultBoard?.id || null,
    });
  } catch (error) {
    console.error('Save pin error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/pins/:id/comments
router.get('/:id/comments', async (req, res) => {
  try {
    const { data: pin } = await supabase
      .from('pins')
      .select('id')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }

    const { data: comments, error } = await supabase
      .from('comments')
      .select(`
        *,
        users!comments_user_id_fkey (
          id,
          username,
          first_name,
          last_name,
          avatar_url
        )
      `)
      .eq('pin_id', req.params.id)
      .order('created_at', { ascending: true });

    if (error) {
      if (isMissingSchema(error)) {
        return res.json({ comments: [], enabled: false });
      }
      console.error('Get comments error:', error.message);
      return res.status(500).json({ message: 'Failed to load comments' });
    }

    res.json({ comments: comments || [], enabled: true });
  } catch (error) {
    console.error('Get comments error:', error);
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

    const { data: pin } = await supabase
      .from('pins')
      .select('id')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!pin) {
      return res.status(404).json({ message: 'Pin not found' });
    }

    const { data: comment, error } = await supabase
      .from('comments')
      .insert([{ pin_id: req.params.id, user_id: req.user.id, text }])
      .select(`
        *,
        users!comments_user_id_fkey (
          id,
          username,
          first_name,
          last_name,
          avatar_url
        )
      `)
      .single();

    if (error) {
      if (isMissingSchema(error)) {
        return res.status(503).json({
          message: 'Comments are not enabled yet. Apply the latest database migration.',
        });
      }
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
    const { data: comment, error: commentError } = await supabase
      .from('comments')
      .select('id, user_id, pin_id')
      .eq('id', req.params.commentId)
      .maybeSingle();

    if (commentError || !comment) {
      return res.status(404).json({ message: 'Comment not found' });
    }

    const { data: pin } = await supabase
      .from('pins')
      .select('user_id')
      .eq('id', comment.pin_id)
      .maybeSingle();

    const canDelete = comment.user_id === req.user.id || pin?.user_id === req.user.id;
    if (!canDelete) {
      return res.status(403).json({ message: 'Not authorized to delete this comment' });
    }

    const { error } = await supabase.from('comments').delete().eq('id', comment.id);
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
