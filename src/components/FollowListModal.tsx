import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, X } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import Avatar from './Avatar';
import type { User } from '../types';

interface FollowListModalProps {
  userId: string;
  type: 'followers' | 'following';
  onClose: () => void;
}

const FollowListModal: React.FC<FollowListModalProps> = ({ userId, type, onClose }) => {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    api
      .get<{ users: User[] }>(`/users/${userId}/${type}`)
      .then((response) => {
        if (!cancelled) setUsers(response.data.users || []);
      })
      .catch((requestError) => {
        if (!cancelled) setError(getErrorMessage(requestError, `Failed to load ${type}`));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userId, type]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const title = type === 'followers' ? 'Followers' : 'Following';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl animate-fade-in">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h2 className="text-lg font-semibold text-gray-900">
            {title} {!loading && <span className="text-gray-500">({users.length})</span>}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-gray-500 hover:bg-gray-100"
            aria-label={`Close ${title.toLowerCase()}`}
          >
            <X size={20} />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {loading ? (
            <div className="flex items-center justify-center py-10 text-gray-500">
              <Loader2 size={20} className="mr-2 animate-spin" />
              Loading...
            </div>
          ) : error ? (
            <p className="p-6 text-center text-sm text-gray-600">{error}</p>
          ) : users.length === 0 ? (
            <p className="p-8 text-center text-sm text-gray-500">
              {type === 'followers' ? 'No followers yet.' : 'Not following anyone yet.'}
            </p>
          ) : (
            <ul className="space-y-1">
              {users.map((person) => (
                <li key={person.id}>
                  <Link
                    to={`/user/${person.id}`}
                    onClick={onClose}
                    className="flex items-center gap-3 rounded-xl p-2 hover:bg-gray-50"
                  >
                    <Avatar
                      src={person.avatar_url}
                      firstName={person.first_name}
                      lastName={person.last_name}
                      username={person.username}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-gray-900">
                        {person.first_name} {person.last_name}
                      </p>
                      <p className="truncate text-sm text-gray-500">@{person.username}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

export default FollowListModal;
