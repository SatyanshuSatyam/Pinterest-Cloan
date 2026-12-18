export interface User {
  id: string;
  email?: string;
  username: string;
  first_name: string;
  last_name: string;
  avatar_url?: string;
  bio?: string;
  pins_count?: number;
  boards_count?: number;
  followers_count?: number;
  following_count?: number;
  is_following?: boolean;
  created_at?: string;
}

export interface PinAuthor {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  avatar_url?: string;
}

export interface Pin {
  id: string;
  user_id?: string;
  title: string;
  description?: string;
  image_url: string;
  link?: string;
  category?: string;
  likes_count: number;
  saves_count: number;
  comments_count?: number;
  liked?: boolean;
  saved?: boolean;
  author_is_following?: boolean;
  board_id?: string | null;
  board_name?: string | null;
  created_at?: string;
  updated_at?: string;
  users: PinAuthor;
}

export interface Board {
  id: string;
  user_id: string;
  name: string;
  description?: string;
  is_private?: boolean;
  pins_count: number;
  cover_url?: string | null;
  created_at?: string;
  updated_at?: string;
  users?: PinAuthor;
}

export interface Comment {
  id: string;
  pin_id: string;
  user_id: string;
  text: string;
  created_at: string;
  users: PinAuthor;
}

export interface PinListResponse {
  pins: Pin[];
  page: number;
  hasMore: boolean;
}

export interface BoardListResponse {
  boards: Board[];
  enabled?: boolean;
}

export interface CommentListResponse {
  comments: Comment[];
  enabled?: boolean;
}
