import { supabase } from '../config/database.js';

export const PIN_SELECT = `
  *,
  users!pins_user_id_fkey (
    id,
    username,
    first_name,
    last_name,
    avatar_url
  ),
  pin_likes (
    user_id
  ),
  pin_saves (
    user_id
  )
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

// Detects errors caused by running the API before applying the latest migration.
export const isMissingSchema = (error) => {
  if (!error) return false;
  const code = String(error.code || '');
  const message = String(error.message || '');
  return (
    ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(code) ||
    /does not exist|could not find the table|could not find the .* column|schema cache/i.test(message)
  );
};

export const getCommentsCount = async (pinId) => {
  try {
    const { count, error } = await supabase
      .from('comments')
      .select('*', { count: 'exact', head: true })
      .eq('pin_id', pinId);
    if (error) return 0;
    return count || 0;
  } catch {
    return 0;
  }
};

export const getOrCreateDefaultBoard = async (userId) => {
  try {
    const { data: existing, error } = await supabase
      .from('boards')
      .select('id')
      .eq('user_id', userId)
      .eq('name', 'Quick saves')
      .maybeSingle();

    if (error) {
      if (!isMissingSchema(error)) console.error('Default board lookup error:', error.message);
      return null;
    }
    if (existing) return existing;

    const { data: created, error: createError } = await supabase
      .from('boards')
      .insert([
        {
          user_id: userId,
          name: 'Quick saves',
          description: 'Pins you save quickly',
        },
      ])
      .select('id')
      .single();

    if (createError) {
      if (createError.code === '23505') {
        const { data: raced } = await supabase
          .from('boards')
          .select('id')
          .eq('user_id', userId)
          .eq('name', 'Quick saves')
          .maybeSingle();
        return raced || null;
      }
      if (!isMissingSchema(createError)) console.error('Default board create error:', createError.message);
      return null;
    }
    return created;
  } catch (error) {
    console.error('Default board error:', error.message);
    return null;
  }
};

export const getUserIdFromReq = (req) => req.user?.id || null;
