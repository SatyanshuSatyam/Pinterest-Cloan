import express from 'express';
import { supabase } from '../config/database.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.js';
import { upload, handleUploadError } from '../middleware/upload.js';
import { isMissingSchema, PIN_SELECT, transformPin } from '../utils/pins.js';

const router = express.Router();

const PUBLIC_FIELDS = 'id, username, first_name, last_name, avatar_url, bio, created_at';
const LIST_FIELDS = 'id, username, first_name, last_name, avatar_url, bio';

const parsePagination = (query) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 50);
  return { page, limit, offset: (page - 1) * limit };
};

const sanitizeSearch = (value = '') =>
  String(value).replace(/[\\%,()]/g, ' ').trim().slice(0, 100);

// GET /api/users/search?q= - search people
router.get('/search', async (req, res) => {
  try {
    const query = sanitizeSearch(req.query.q);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 12, 1), 50);

    if (!query) return res.json({ users: [] });

    const { data, error } = await supabase
      .from('users')
      .select(LIST_FIELDS)
      .or(
        `username.ilike.%${query}%,first_name.ilike.%${query}%,last_name.ilike.%${query}%`
      )
      .limit(limit);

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
    const { data: user, error } = await supabase
      .from('users')
      .select(PUBLIC_FIELDS)
      .eq('id', req.params.id)
      .maybeSingle();

    if (error || !user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const [pinsResult, followersResult, followingResult, boardsResult] = await Promise.all([
      supabase.from('pins').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
      supabase
        .from('user_follows')
        .select('*', { count: 'exact', head: true })
        .eq('following_id', user.id),
      supabase
        .from('user_follows')
        .select('*', { count: 'exact', head: true })
        .eq('follower_id', user.id),
      supabase.from('boards').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
    ]);

    let isFollowing = false;
    if (req.user && req.user.id !== user.id) {
      const { data: follow } = await supabase
        .from('user_follows')
        .select('id')
        .eq('follower_id', req.user.id)
        .eq('following_id', user.id)
        .maybeSingle();
      isFollowing = Boolean(follow);
    }

    res.json({
      ...user,
      pins_count: pinsResult.count || 0,
      followers_count: followersResult.count || 0,
      following_count: followingResult.count || 0,
      boards_count: boardsResult.error ? 0 : boardsResult.count || 0,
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

    const { data: pins, error } = await supabase
      .from('pins')
      .select(PIN_SELECT)
      .eq('user_id', req.params.id)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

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

    let savedPins = [];
    let saveError = null;

    const withBoards = await supabase
      .from('pin_saves')
      .select(`
        board_id,
        boards ( id, name ),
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
      .eq('user_id', req.params.id)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (withBoards.error && isMissingSchema(withBoards.error)) {
      const fallback = await supabase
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
        .eq('user_id', req.params.id)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);
      savedPins = fallback.data || [];
      saveError = fallback.error;
    } else {
      savedPins = withBoards.data || [];
      saveError = withBoards.error;
    }

    if (saveError) {
      console.error('Get saved pins error:', saveError.message);
      return res.status(500).json({ message: 'Failed to fetch saved pins' });
    }

    const pins = savedPins
      .map((save) => {
        if (!save.pins) return null;
        const boardInfo = Array.isArray(save.boards) ? save.boards[0] : save.boards;
        return {
          ...transformPin(save.pins, req.user.id),
          board_id: save.board_id || null,
          board_name: boardInfo?.name || null,
        };
      })
      .filter(Boolean);

    res.json({
      pins,
      page,
      hasMore: savedPins.length === limit,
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
        const { data: existing } = await supabase
          .from('users')
          .select('id')
          .eq('username', username)
          .neq('id', req.user.id)
          .maybeSingle();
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

    const { data: user, error } = await supabase
      .from('users')
      .update(updates)
      .eq('id', req.user.id)
      .select('id, email, username, first_name, last_name, avatar_url, bio, created_at')
      .single();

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

      const { data: user, error } = await supabase
        .from('users')
        .update({ avatar_url: req.file.path })
        .eq('id', req.user.id)
        .select('id, email, username, first_name, last_name, avatar_url, bio, created_at')
        .single();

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
    const { data: follows, error } = await supabase
      .from('user_follows')
      .select('follower_id')
      .eq('following_id', req.params.id)
      .limit(100);

    if (error) {
      return res.status(500).json({ message: 'Failed to fetch followers' });
    }
    const ids = (follows || []).map((follow) => follow.follower_id);
    if (ids.length === 0) return res.json({ users: [] });

    const { data: users, error: usersError } = await supabase
      .from('users')
      .select(LIST_FIELDS)
      .in('id', ids);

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
    const { data: follows, error } = await supabase
      .from('user_follows')
      .select('following_id')
      .eq('follower_id', req.params.id)
      .limit(100);

    if (error) {
      return res.status(500).json({ message: 'Failed to fetch following' });
    }
    const ids = (follows || []).map((follow) => follow.following_id);
    if (ids.length === 0) return res.json({ users: [] });

    const { data: users, error: usersError } = await supabase
      .from('users')
      .select(LIST_FIELDS)
      .in('id', ids);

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

    const { data: targetUser, error: userError } = await supabase
      .from('users')
      .select('id')
      .eq('id', targetUserId)
      .maybeSingle();

    if (userError || !targetUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    const { data: existingFollow } = await supabase
      .from('user_follows')
      .select('id')
      .eq('follower_id', currentUserId)
      .eq('following_id', targetUserId)
      .maybeSingle();

    if (existingFollow) {
      const { error } = await supabase
        .from('user_follows')
        .delete()
        .eq('follower_id', currentUserId)
        .eq('following_id', targetUserId);

      if (error) return res.status(500).json({ message: 'Failed to unfollow user' });
      return res.json({ message: 'User unfollowed', following: false });
    }

    const { error } = await supabase
      .from('user_follows')
      .insert([{ follower_id: currentUserId, following_id: targetUserId }]);

    if (error) return res.status(500).json({ message: 'Failed to follow user' });
    return res.json({ message: 'User followed', following: true });
  } catch (error) {
    console.error('Follow user error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
