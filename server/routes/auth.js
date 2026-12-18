import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { supabase } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;
const PUBLIC_FIELDS = 'id, email, username, first_name, last_name, avatar_url, bio, created_at';

const generateToken = (userId) => {
  return jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: '7d' });
};

const withoutPassword = (user) => {
  const safeUser = { ...user };
  delete safeUser.password_hash;
  return safeUser;
};

// GET /api/auth/check-username?username= - availability check for signup
router.get('/check-username', async (req, res) => {
  try {
    const username = String(req.query.username || '').trim();
    if (!USERNAME_REGEX.test(username)) {
      return res.json({ available: false, message: 'Invalid username format' });
    }

    const { data: existing } = await supabase
      .from('users')
      .select('id')
      .eq('username', username)
      .maybeSingle();

    res.json({ available: !existing });
  } catch (error) {
    console.error('Check username error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/auth/signup
router.post('/signup', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const username = String(req.body?.username || '').trim();
    const firstName = String(req.body?.firstName || '').trim();
    const lastName = String(req.body?.lastName || '').trim();

    if (!email || !password || !username || !firstName || !lastName) {
      return res.status(400).json({ message: 'All fields are required' });
    }
    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({ message: 'Please enter a valid email address' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long' });
    }
    if (password.length > 128) {
      return res.status(400).json({ message: 'Password is too long' });
    }
    if (!USERNAME_REGEX.test(username)) {
      return res.status(400).json({
        message: 'Username must be 3-20 characters (letters, numbers, underscores)',
      });
    }
    if (firstName.length > 50 || lastName.length > 50) {
      return res.status(400).json({ message: 'Names must be 50 characters or fewer' });
    }

    const { data: existingEmail } = await supabase
      .from('users')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (existingEmail) {
      return res.status(400).json({ message: 'Email already exists' });
    }

    const { data: existingUsername } = await supabase
      .from('users')
      .select('id')
      .eq('username', username)
      .maybeSingle();

    if (existingUsername) {
      return res.status(400).json({ message: 'Username already exists' });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const { data: newUser, error } = await supabase
      .from('users')
      .insert([
        {
          email,
          username,
          first_name: firstName,
          last_name: lastName,
          password_hash: hashedPassword,
          avatar_url: `https://ui-avatars.com/api/?name=${encodeURIComponent(
            `${firstName} ${lastName}`
          )}&background=e60023&color=fff&size=200`,
        },
      ])
      .select(PUBLIC_FIELDS)
      .single();

    if (error) {
      if (error.code === '23505') {
        return res.status(400).json({ message: 'Email or username already exists' });
      }
      console.error('Signup error:', error.message);
      return res.status(500).json({ message: 'Failed to create user' });
    }

    res.status(201).json({
      message: 'User created successfully',
      token: generateToken(newUser.id),
      user: newUser,
    });
  } catch (error) {
    console.error('Signup error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const { data: user, error } = await supabase
      .from('users')
      .select('*')
      .eq('email', email)
      .maybeSingle();

    if (error || !user) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    res.json({
      message: 'Login successful',
      token: generateToken(user.id),
      user: withoutPassword(user),
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/auth/me
router.get('/me', authenticateToken, async (req, res) => {
  try {
    res.json({ user: withoutPassword(req.user) });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
