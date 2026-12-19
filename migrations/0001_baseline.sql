-- 0001_baseline.sql
--
-- Clean baseline built from the two original Supabase migrations:
--   supabase/migrations/20250802112036_silver_rice.sql
--   supabase/migrations/20251218000000_boards_comments.sql
--
-- Intentional difference: RLS is NOT enabled and no policies are created.
-- The original 16 policies were all `USING (true)` / `WITH CHECK (true)` and
-- provided no row-level protection. Authorization lives in the Express API,
-- and the runtime role `app_user` is limited to DML.
--
-- Everything else is preserved: tables, columns, defaults, PK/FK/UNIQUE/CHECK
-- constraints, indexes, the update_updated_at_column() function, and triggers.
--
-- Do NOT add BEGIN/COMMIT here: scripts/migrate.sh wraps each file in a single
-- transaction together with its schema_migrations bookkeeping row.

-- Tables ---------------------------------------------------------------------

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL,
  username text UNIQUE NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  password_hash text NOT NULL,
  avatar_url text DEFAULT '',
  bio text DEFAULT '',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE boards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text DEFAULT '',
  is_private boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE pins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text DEFAULT '',
  image_url text NOT NULL,
  link text DEFAULT '',
  category text DEFAULT 'general',
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE pin_likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pin_id uuid REFERENCES pins(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  UNIQUE(pin_id, user_id)
);

CREATE TABLE pin_saves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pin_id uuid REFERENCES pins(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  UNIQUE(pin_id, user_id)
);

CREATE TABLE user_follows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  follower_id uuid REFERENCES users(id) ON DELETE CASCADE,
  following_id uuid REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  UNIQUE(follower_id, following_id),
  CHECK (follower_id != following_id)
);

CREATE TABLE comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pin_id uuid NOT NULL REFERENCES pins(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text text NOT NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Link saves to boards. Added by ALTER in the original history, so board_id is
-- the last pin_saves column, matching the live schema's column order.
ALTER TABLE pin_saves ADD COLUMN board_id uuid REFERENCES boards(id) ON DELETE SET NULL;

-- Indexes --------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_pins_user_id ON pins(user_id);
CREATE INDEX IF NOT EXISTS idx_pins_created_at ON pins(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pins_category ON pins(category);
CREATE INDEX IF NOT EXISTS idx_pin_likes_pin_id ON pin_likes(pin_id);
CREATE INDEX IF NOT EXISTS idx_pin_likes_user_id ON pin_likes(user_id);
CREATE INDEX IF NOT EXISTS idx_pin_saves_pin_id ON pin_saves(pin_id);
CREATE INDEX IF NOT EXISTS idx_pin_saves_user_id ON pin_saves(user_id);
CREATE INDEX IF NOT EXISTS idx_user_follows_follower ON user_follows(follower_id);
CREATE INDEX IF NOT EXISTS idx_user_follows_following ON user_follows(following_id);
CREATE INDEX IF NOT EXISTS idx_boards_user_id ON boards(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_boards_user_name_unique ON boards(user_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_pin_saves_board_id ON pin_saves(board_id);
CREATE INDEX IF NOT EXISTS idx_comments_pin_id ON comments(pin_id);
CREATE INDEX IF NOT EXISTS idx_comments_created_at ON comments(created_at);

-- updated_at trigger function and triggers -----------------------------------

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_pins_updated_at
  BEFORE UPDATE ON pins
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_boards_updated_at
  BEFORE UPDATE ON boards
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_comments_updated_at
  BEFORE UPDATE ON comments
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();
