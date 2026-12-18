/*
  # Boards and Comments

  Adds the two missing core Pinterest features:

  1. `boards`
     - Pinterest-style collections that saved Pins belong to.
     - `pin_saves.board_id` links a save to a board.
     - Deleting a board keeps the saved Pins (board_id becomes NULL).

  2. `comments`
     - Threaded (flat) comments on Pins.

  Note: the Express API talks to Supabase with the service role key, which
  bypasses RLS. Ownership checks are enforced in the API routes. The policies
  below mirror the permissive style of the initial migration for direct access.
*/

-- Boards table
CREATE TABLE IF NOT EXISTS boards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text DEFAULT '',
  is_private boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_boards_user_id ON boards(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_boards_user_name_unique ON boards(user_id, lower(name));

-- Link saves to boards
ALTER TABLE pin_saves ADD COLUMN IF NOT EXISTS board_id uuid REFERENCES boards(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_pin_saves_board_id ON pin_saves(board_id);

-- Comments table
CREATE TABLE IF NOT EXISTS comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pin_id uuid NOT NULL REFERENCES pins(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text text NOT NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_comments_pin_id ON comments(pin_id);
CREATE INDEX IF NOT EXISTS idx_comments_created_at ON comments(created_at);

-- Row Level Security
ALTER TABLE boards ENABLE ROW LEVEL SECURITY;
ALTER TABLE comments ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'boards' AND policyname = 'Boards are viewable by everyone'
  ) THEN
    CREATE POLICY "Boards are viewable by everyone"
      ON boards FOR SELECT USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'boards' AND policyname = 'Authenticated users can manage their boards'
  ) THEN
    CREATE POLICY "Authenticated users can manage their boards"
      ON boards FOR ALL USING (true) WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'comments' AND policyname = 'Comments are viewable by everyone'
  ) THEN
    CREATE POLICY "Comments are viewable by everyone"
      ON comments FOR SELECT USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'comments' AND policyname = 'Authenticated users can manage their comments'
  ) THEN
    CREATE POLICY "Authenticated users can manage their comments"
      ON comments FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;

-- updated_at trigger function (safe to re-create)
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_boards_updated_at ON boards;
CREATE TRIGGER update_boards_updated_at
  BEFORE UPDATE ON boards
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_comments_updated_at ON comments;
CREATE TRIGGER update_comments_updated_at
  BEFORE UPDATE ON comments
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();
