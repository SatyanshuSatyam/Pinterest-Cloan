import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, MessageCircle, Send, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatRelativeTime } from '../lib/format';
import Avatar from './Avatar';
import type { Comment, CommentListResponse } from '../types';

interface CommentSectionProps {
  pinId: string;
  pinOwnerId?: string;
  onCountChange?: (count: number) => void;
}

const CommentSection: React.FC<CommentSectionProps> = ({ pinId, pinOwnerId, onCountChange }) => {
  const { user } = useAuth();
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchComments = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get<CommentListResponse>(`/pins/${pinId}/comments`);
      const list = response.data.comments || [];
      setComments(list);
      setEnabled(response.data.enabled !== false);
      onCountChange?.(list.length);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to load comments'));
      setEnabled(false);
    } finally {
      setLoading(false);
    }
  }, [pinId, onCountChange]);

  useEffect(() => {
    fetchComments();
  }, [fetchComments]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;

    setSubmitting(true);
    try {
      const response = await api.post<Comment>(`/pins/${pinId}/comments`, { text: trimmed });
      setComments((previous) => [...previous, response.data]);
      setText('');
      onCountChange?.(comments.length + 1);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to post comment'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    setDeletingId(commentId);
    try {
      await api.delete(`/pins/${pinId}/comments/${commentId}`);
      setComments((previous) => previous.filter((comment) => comment.id !== commentId));
      onCountChange?.(Math.max(0, comments.length - 1));
      toast.success('Comment deleted');
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to delete comment'));
    } finally {
      setDeletingId(null);
    }
  };

  const canDelete = (comment: Comment) =>
    Boolean(user && (user.id === comment.user_id || user.id === pinOwnerId));

  return (
    <section className="border-t border-gray-200 pt-8" aria-label="Comments">
      <div className="flex items-center gap-2 mb-5">
        <MessageCircle size={22} className="text-gray-700" />
        <h2 className="text-xl font-semibold text-gray-900">
          Comments {comments.length > 0 && <span className="text-gray-500">({comments.length})</span>}
        </h2>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-500">
          <Loader2 size={16} className="animate-spin" />
          Loading comments...
        </div>
      ) : !enabled ? (
        <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
          Comments are not enabled yet. Apply the latest database migration to turn them on.
        </div>
      ) : (
        <>
          {comments.length > 0 ? (
            <ul className="space-y-4 mb-6">
              {comments.map((comment) => (
                <li key={comment.id} className="flex items-start gap-3">
                  <Link to={`/user/${comment.user_id}`} className="shrink-0">
                    <Avatar
                      src={comment.users?.avatar_url}
                      firstName={comment.users?.first_name}
                      lastName={comment.users?.last_name}
                      username={comment.users?.username}
                      size="md"
                    />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm">
                      <Link
                        to={`/user/${comment.user_id}`}
                        className="font-semibold text-gray-900 hover:underline"
                      >
                        {comment.users?.first_name} {comment.users?.last_name}
                      </Link>
                      <span className="text-xs text-gray-500">
                        {formatRelativeTime(comment.created_at)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-gray-700 whitespace-pre-wrap break-words">
                      {comment.text}
                    </p>
                  </div>
                  {canDelete(comment) && (
                    <button
                      type="button"
                      onClick={() => handleDelete(comment.id)}
                      disabled={deletingId === comment.id}
                      className="p-1.5 text-gray-400 hover:text-red-600 disabled:opacity-50"
                      aria-label="Delete comment"
                    >
                      {deletingId === comment.id ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <Trash2 size={16} />
                      )}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mb-6 text-sm text-gray-500">
              No comments yet. Start the conversation!
            </p>
          )}

          {user ? (
            <form onSubmit={handleSubmit} className="flex items-start gap-3">
              <Avatar
                src={user.avatar_url}
                firstName={user.first_name}
                lastName={user.last_name}
                username={user.username}
                size="md"
              />
              <div className="flex-1">
                <textarea
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  rows={2}
                  maxLength={500}
                  placeholder="Add a comment"
                  className="w-full resize-none rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
                  aria-label="Add a comment"
                />
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-xs text-gray-400">{text.length}/500</span>
                  <button
                    type="submit"
                    disabled={submitting || !text.trim()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <Send size={15} />
                    )}
                    Post
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <p className="text-sm text-gray-600">
              <Link to="/login" className="font-medium text-red-600 hover:underline">
                Log in
              </Link>{' '}
              to join the conversation.
            </p>
          )}
        </>
      )}
    </section>
  );
};

export default CommentSection;
