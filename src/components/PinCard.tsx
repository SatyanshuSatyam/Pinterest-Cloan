import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, ExternalLink, Heart, Share2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from '../lib/api';
import { formatCount } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import Avatar from './Avatar';
import SaveToBoardModal from './SaveToBoardModal';
import type { Pin } from '../types';

interface PinCardProps {
  pin: Pin;
  onPinUpdate?: (pinId: string, updates: Partial<Pin>) => void;
}

const PinCard: React.FC<PinCardProps> = ({ pin, onPinUpdate }) => {
  const { user } = useAuth();
  const [liked, setLiked] = useState(Boolean(pin.liked));
  const [saved, setSaved] = useState(Boolean(pin.saved));
  const [likesCount, setLikesCount] = useState(pin.likes_count ?? 0);
  const [savesCount, setSavesCount] = useState(pin.saves_count ?? 0);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [showOverlay, setShowOverlay] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);

  useEffect(() => {
    setLiked(Boolean(pin.liked));
    setSaved(Boolean(pin.saved));
    setLikesCount(pin.likes_count ?? 0);
    setSavesCount(pin.saves_count ?? 0);
  }, [pin.id, pin.liked, pin.saved, pin.likes_count, pin.saves_count]);

  const handleLike = async (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();

    if (!user) {
      toast.error('Please log in to like Pins');
      return;
    }

    try {
      const response = await api.post<{ liked: boolean; likes_count?: number }>(
        `/pins/${pin.id}/like`
      );
      const newLiked = Boolean(response.data.liked);
      const nextCount =
        typeof response.data.likes_count === 'number'
          ? response.data.likes_count
          : Math.max(0, likesCount + (newLiked ? 1 : -1));
      setLiked(newLiked);
      setLikesCount(nextCount);
      onPinUpdate?.(pin.id, { liked: newLiked, likes_count: nextCount });
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to update like'));
    }
  };

  const handleOpenSave = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!user) {
      toast.error('Please log in to save Pins');
      return;
    }
    setShowSaveModal(true);
  };

  const handleSaved = (newSaved: boolean) => {
    const delta = newSaved === saved ? 0 : newSaved ? 1 : -1;
    const nextCount = Math.max(0, savesCount + delta);
    setSaved(newSaved);
    setSavesCount(nextCount);
    onPinUpdate?.(pin.id, { saved: newSaved, saves_count: nextCount });
  };

  const handleShare = async (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const url = `${window.location.origin}/pin/${pin.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: pin.title, text: pin.description || undefined, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast.success('Link copied to clipboard');
      }
    } catch {
      // User cancelled the share sheet.
    }
  };

  const handleExternalLink = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (pin.link) {
      window.open(pin.link.startsWith('http') ? pin.link : `https://${pin.link}`, '_blank', 'noopener,noreferrer');
    }
  };

  const author = pin.users;

  return (
    <article className="group relative mb-4 break-inside-avoid">
      <div
        className="relative overflow-hidden rounded-2xl bg-gray-100"
        onMouseEnter={() => setShowOverlay(true)}
        onMouseLeave={() => setShowOverlay(false)}
      >
        <Link to={`/pin/${pin.id}`} className="block" aria-label={`View Pin: ${pin.title}`}>
          {imageError ? (
            <div className="flex aspect-[3/4] w-full flex-col items-center justify-center bg-gray-100 text-gray-400">
              <span className="text-3xl">🖼️</span>
              <span className="mt-2 text-xs">Image unavailable</span>
            </div>
          ) : (
            <img
              src={pin.image_url}
              alt={pin.title}
              loading="lazy"
              onLoad={() => setImageLoaded(true)}
              onError={() => setImageError(true)}
              className={`w-full h-auto object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                imageLoaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}

          {!imageLoaded && !imageError && (
            <div className="absolute inset-0 flex items-center justify-center bg-gray-100">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-300 border-t-gray-500" />
            </div>
          )}
        </Link>

        {/* Mobile save button (hover overlay is not available on touch devices) */}
        <button
          type="button"
          onClick={handleOpenSave}
          className={`sm:hidden absolute right-2 top-2 rounded-full px-3 py-1.5 text-xs font-semibold shadow ${
            saved ? 'bg-black text-white' : 'bg-red-600 text-white'
          }`}
        >
          {saved ? 'Saved' : 'Save'}
        </button>

        {/* Hover actions */}
        <div
          className={`pointer-events-none absolute inset-0 flex flex-col justify-between p-3 opacity-0 transition-opacity duration-200 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 ${
            showOverlay ? 'opacity-100' : ''
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex gap-2">
              {pin.link && (
                <button
                  type="button"
                  onClick={handleExternalLink}
                  className="rounded-full bg-white/95 p-2 text-gray-700 shadow hover:bg-white"
                  title="Visit link"
                  aria-label="Visit destination link"
                >
                  <ExternalLink size={16} />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleOpenSave}
              className={`rounded-full px-4 py-2 text-sm font-semibold shadow transition-colors ${
                saved ? 'bg-black text-white' : 'bg-red-600 text-white hover:bg-red-700'
              }`}
            >
              {saved ? 'Saved' : 'Save'}
            </button>
          </div>

          <div className="flex items-end justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleLike}
                className="flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-2 text-xs text-gray-700 shadow hover:bg-white"
                aria-label={liked ? 'Unlike Pin' : 'Like Pin'}
                aria-pressed={liked}
              >
                <Heart
                  size={16}
                  className={liked ? 'fill-red-500 text-red-500' : 'text-gray-700'}
                />
                <span>{formatCount(likesCount)}</span>
              </button>

              <button
                type="button"
                onClick={handleOpenSave}
                className="flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-2 text-xs text-gray-700 shadow hover:bg-white"
                aria-label="See who saved this Pin"
              >
                <Bookmark size={16} className={saved ? 'fill-black text-black' : 'text-gray-700'} />
                <span>{formatCount(savesCount)}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleShare}
              className="rounded-full bg-white/95 p-2 text-gray-700 shadow hover:bg-white"
              aria-label="Share Pin"
            >
              <Share2 size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Pin info */}
      <div className="px-1 pt-2">
        <Link to={`/pin/${pin.id}`}>
          <h3 className="line-clamp-2 text-sm font-semibold text-gray-900 hover:underline">
            {pin.title}
          </h3>
        </Link>

        {pin.description && (
          <p className="mt-1 line-clamp-2 text-xs text-gray-600">{pin.description}</p>
        )}

        {author && (
          <Link
            to={`/user/${author.id}`}
            className="mt-2 inline-flex max-w-full items-center gap-2 rounded-full pr-2 hover:opacity-80"
          >
            <Avatar
              src={author.avatar_url}
              firstName={author.first_name}
              lastName={author.last_name}
              username={author.username}
              size="xs"
            />
            <span className="truncate text-xs font-medium text-gray-700">
              {author.first_name} {author.last_name}
            </span>
          </Link>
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
    </article>
  );
};

export default PinCard;
