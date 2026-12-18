import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  Download,
  ExternalLink,
  Heart,
  Loader2,
  MessageCircle,
  Pencil,
  Share2,
  Trash2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from '../lib/api';
import { formatCount, formatDate } from '../lib/format';
import { getCategory } from '../lib/constants';
import { useAuth } from '../context/AuthContext';
import Avatar from '../components/Avatar';
import CommentSection from '../components/CommentSection';
import EditPinModal from '../components/EditPinModal';
import MasonryGrid from '../components/MasonryGrid';
import SaveToBoardModal from '../components/SaveToBoardModal';
import type { Pin } from '../types';

const PinDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [pin, setPin] = useState<Pin | null>(null);
  const [related, setRelated] = useState<Pin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [likesCount, setLikesCount] = useState(0);
  const [savesCount, setSavesCount] = useState(0);
  const [commentsCount, setCommentsCount] = useState(0);
  const [isFollowing, setIsFollowing] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const fetchPin = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const response = await api.get<Pin>(`/pins/${id}`);
      const data = response.data;
      setPin(data);
      setLiked(Boolean(data.liked));
      setSaved(Boolean(data.saved));
      setLikesCount(data.likes_count ?? 0);
      setSavesCount(data.saves_count ?? 0);
      setCommentsCount(data.comments_count ?? 0);
      setIsFollowing(Boolean(data.author_is_following));
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Pin not found'));
      setPin(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchPin();
  }, [fetchPin]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    api
      .get<{ pins: Pin[] }>(`/pins/${id}/related`, { params: { limit: 12 } })
      .then((response) => {
        if (!cancelled) setRelated(response.data.pins || []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleCommentsCountChange = useCallback((count: number) => {
    setCommentsCount(count);
  }, []);

  const handleLike = async () => {
    if (!user) {
      toast.error('Please log in to like Pins');
      return;
    }
    try {
      const response = await api.post<{ liked: boolean; likes_count?: number }>(
        `/pins/${pin?.id}/like`
      );
      const newLiked = Boolean(response.data.liked);
      setLiked(newLiked);
      setLikesCount((previous) =>
        typeof response.data.likes_count === 'number'
          ? response.data.likes_count
          : Math.max(0, previous + (newLiked ? 1 : -1))
      );
    } catch (requestError) {
      toast.error(getErrorMessage(requestError, 'Failed to update like'));
    }
  };

  const handleOpenSave = () => {
    if (!user) {
      toast.error('Please log in to save Pins');
      return;
    }
    setShowSaveModal(true);
  };

  const handleSaved = (newSaved: boolean) => {
    const delta = newSaved === saved ? 0 : newSaved ? 1 : -1;
    setSaved(newSaved);
    setSavesCount((previous) => Math.max(0, previous + delta));
  };

  const handleFollow = async () => {
    if (!pin) return;
    if (!user) {
      toast.error('Please log in to follow creators');
      return;
    }
    try {
      const response = await api.post<{ following: boolean }>(`/users/${pin.users.id}/follow`);
      setIsFollowing(Boolean(response.data.following));
      toast.success(response.data.following ? 'Following creator' : 'Unfollowed creator');
    } catch (requestError) {
      toast.error(getErrorMessage(requestError, 'Failed to update follow'));
    }
  };

  const handleShare = async () => {
    if (!pin) return;
    const url = `${window.location.origin}/pin/${pin.id}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: pin.title, text: pin.description || undefined, url });
        return;
      } catch {
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied to clipboard');
    } catch {
      toast.error('Could not copy link');
    }
  };

  const handleDownload = () => {
    if (!pin) return;
    const anchor = document.createElement('a');
    anchor.href = pin.image_url;
    anchor.download = `${pin.title || 'pin'}.jpg`;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.click();
  };

  const handleExternalLink = () => {
    if (pin?.link) {
      window.open(
        pin.link.startsWith('http') ? pin.link : `https://${pin.link}`,
        '_blank',
        'noopener,noreferrer'
      );
    }
  };

  const handleDelete = async () => {
    if (!pin) return;
    if (!window.confirm('Delete this Pin permanently?')) return;

    setDeleting(true);
    try {
      await api.delete(`/pins/${pin.id}`);
      toast.success('Pin deleted');
      navigate(`/user/${user?.id || ''}`);
    } catch (requestError) {
      toast.error(getErrorMessage(requestError, 'Failed to delete Pin'));
    } finally {
      setDeleting(false);
    }
  };

  const handlePinUpdated = (updatedPin: Pin) => {
    setPin((previous) => (previous ? { ...previous, ...updatedPin } : updatedPin));
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
          <div className="aspect-[4/5] w-full animate-pulse rounded-3xl bg-gray-200" />
          <div className="space-y-4">
            <div className="h-8 w-3/4 animate-pulse rounded bg-gray-200" />
            <div className="h-4 w-full animate-pulse rounded bg-gray-200" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-gray-200" />
            <div className="h-12 w-40 animate-pulse rounded-full bg-gray-200" />
          </div>
        </div>
      </div>
    );
  }

  if (!pin) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center px-4">
        <div className="text-center">
          <h2 className="mb-2 text-2xl font-bold text-gray-900">Pin not found</h2>
          <p className="mb-4 text-gray-600">{error || 'This Pin may have been removed.'}</p>
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700"
          >
            <ArrowLeft size={16} />
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  const category = getCategory(pin.category);
  const author = pin.users;
  const isOwner = Boolean(user && user.id === author?.id);

  return (
    <div className="min-h-screen bg-white">
      {/* Top bar */}
      <div className="z-40 border-b border-gray-100 bg-white/95 backdrop-blur sm:sticky sm:top-16">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
          >
            <ArrowLeft size={20} />
            Back
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleShare}
              className="rounded-full p-2 text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              aria-label="Share Pin"
              title="Share"
            >
              <Share2 size={20} />
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="rounded-full p-2 text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              aria-label="Download image"
              title="Download image"
            >
              <Download size={20} />
            </button>
            {isOwner && (
              <>
                <button
                  type="button"
                  onClick={() => setShowEditModal(true)}
                  className="ml-1 inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
                >
                  <Pencil size={16} />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  {deleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                  Delete
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
          {/* Image */}
          <div className="overflow-hidden rounded-3xl bg-gray-100">
            <img
              src={pin.image_url}
              alt={pin.title}
              className="h-auto max-h-[80vh] w-full object-contain"
            />
          </div>

          {/* Details */}
          <div className="flex flex-col">
            <div className="mb-5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleLike}
                className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-medium transition-colors ${
                  liked ? 'bg-red-50 text-red-600' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
                aria-pressed={liked}
              >
                <Heart size={18} className={liked ? 'fill-current' : ''} />
                {formatCount(likesCount)}
              </button>
              <button
                type="button"
                onClick={handleOpenSave}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                  saved ? 'bg-black text-white' : 'bg-red-600 text-white hover:bg-red-700'
                }`}
              >
                <Bookmark size={17} className={saved ? 'fill-current' : ''} />
                {saved ? 'Saved' : 'Save'}
              </button>
              <button
                type="button"
                onClick={handleShare}
                className="inline-flex items-center gap-2 rounded-full bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200"
              >
                <Share2 size={17} />
                Share
              </button>
              {pin.link && (
                <button
                  type="button"
                  onClick={handleExternalLink}
                  className="inline-flex items-center gap-2 rounded-full bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200"
                >
                  <ExternalLink size={17} />
                  Visit
                </button>
              )}
            </div>

            <h1 className="mb-3 text-3xl font-bold leading-tight text-gray-900">{pin.title}</h1>

            {pin.description && (
              <p className="mb-5 whitespace-pre-wrap text-base leading-relaxed text-gray-700">
                {pin.description}
              </p>
            )}

            <div className="mb-5 flex flex-wrap items-center gap-2 text-sm text-gray-500">
              <Link
                to={`/?category=${category.value}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-3 py-1 font-medium text-gray-700 hover:bg-gray-200"
              >
                <span aria-hidden="true">{category.emoji}</span>
                {category.label}
              </Link>
              {pin.created_at && <span>· {formatDate(pin.created_at)}</span>}
            </div>

            <div className="mb-6 flex flex-wrap items-center gap-5 text-sm text-gray-600">
              <span className="inline-flex items-center gap-1.5">
                <Heart size={16} />
                {formatCount(likesCount)} likes
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Bookmark size={16} />
                {formatCount(savesCount)} saves
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MessageCircle size={16} />
                {formatCount(commentsCount)} comments
              </span>
            </div>

            <div className="mt-auto flex items-center justify-between gap-3 rounded-2xl border border-gray-100 bg-gray-50 p-3">
              <Link to={`/user/${author.id}`} className="flex min-w-0 items-center gap-3">
                <Avatar
                  src={author.avatar_url}
                  firstName={author.first_name}
                  lastName={author.last_name}
                  username={author.username}
                  size="lg"
                />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-gray-900">
                    {author.first_name} {author.last_name}
                  </p>
                  <p className="truncate text-sm text-gray-500">@{author.username}</p>
                </div>
              </Link>

              {!isOwner && (
                <button
                  type="button"
                  onClick={handleFollow}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                    isFollowing
                      ? 'bg-white text-gray-700 ring-1 ring-gray-300 hover:bg-gray-100'
                      : 'bg-black text-white hover:bg-gray-800'
                  }`}
                >
                  {isFollowing ? <UserMinus size={16} /> : <UserPlus size={16} />}
                  {isFollowing ? 'Following' : 'Follow'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Comments */}
        <div className="mt-12 max-w-3xl">
          <CommentSection
            pinId={pin.id}
            pinOwnerId={author.id}
            onCountChange={handleCommentsCountChange}
          />
        </div>

        {/* Related Pins */}
        {related.length > 0 && (
          <section className="mt-12 border-t border-gray-200 pt-8" aria-label="More like this">
            <h2 className="mb-2 text-xl font-semibold text-gray-900">More like this</h2>
            <MasonryGrid pins={related} />
          </section>
        )}
      </div>

      {showSaveModal && (
        <SaveToBoardModal
          pinId={pin.id}
          isSaved={saved}
          onClose={() => setShowSaveModal(false)}
          onSaved={handleSaved}
        />
      )}

      {showEditModal && (
        <EditPinModal
          pin={pin}
          onClose={() => setShowEditModal(false)}
          onUpdated={handlePinUpdated}
        />
      )}
    </div>
  );
};

export default PinDetailsPage;
