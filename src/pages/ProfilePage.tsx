import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Lock, Pencil, Plus, Settings, UserMinus, UserPlus } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from '../lib/api';
import { formatCount } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import Avatar from '../components/Avatar';
import BoardModal from '../components/BoardModal';
import EditProfileModal from '../components/EditProfileModal';
import FollowListModal from '../components/FollowListModal';
import MasonryGrid from '../components/MasonryGrid';
import type { Board, BoardListResponse, Pin, User } from '../types';

type ProfileTab = 'created' | 'boards' | 'saved';

const ProfilePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user: currentUser, updateUser } = useAuth();

  const [profileUser, setProfileUser] = useState<User | null>(null);
  const [pins, setPins] = useState<Pin[]>([]);
  const [savedPins, setSavedPins] = useState<Pin[]>([]);
  const [boards, setBoards] = useState<Board[]>([]);
  const [boardsEnabled, setBoardsEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileTab>('created');
  const [isFollowing, setIsFollowing] = useState(false);
  const [followersCount, setFollowersCount] = useState(0);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [showBoardModal, setShowBoardModal] = useState(false);
  const [editingBoard, setEditingBoard] = useState<Board | null>(null);
  const [followList, setFollowList] = useState<'followers' | 'following' | null>(null);

  const isOwnProfile = Boolean(currentUser && currentUser.id === id);

  useEffect(() => {
    if (!isOwnProfile && activeTab === 'saved') {
      setActiveTab('created');
    }
  }, [isOwnProfile, activeTab]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;

    const loadProfile = async () => {
      setLoading(true);
      setError(null);
      try {
        const [profileResponse, pinsResponse, boardsResponse] = await Promise.all([
          api.get<User>(`/users/${id}`),
          api.get<{ pins: Pin[] }>(`/users/${id}/pins`, { params: { limit: 50 } }),
          api.get<BoardListResponse>(`/boards/user/${id}`),
        ]);

        if (cancelled) return;

        setProfileUser(profileResponse.data);
        setIsFollowing(Boolean(profileResponse.data.is_following));
        setFollowersCount(profileResponse.data.followers_count ?? 0);
        setPins(pinsResponse.data.pins || []);
        setBoards(boardsResponse.data.boards || []);
        setBoardsEnabled(boardsResponse.data.enabled !== false);

        if (isOwnProfile) {
          try {
            const savedResponse = await api.get<{ pins: Pin[] }>(`/users/${id}/saved`, {
              params: { limit: 50 },
            });
            if (!cancelled) setSavedPins(savedResponse.data.pins || []);
          } catch {
            if (!cancelled) setSavedPins([]);
          }
        } else {
          setSavedPins([]);
        }
      } catch (requestError) {
        if (!cancelled) {
          setError(getErrorMessage(requestError, 'User not found'));
          setProfileUser(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadProfile();
    return () => {
      cancelled = true;
    };
  }, [id, isOwnProfile]);

  const handleFollow = async () => {
    if (!id) return;
    if (!currentUser) {
      toast.error('Please log in to follow creators');
      navigate('/login');
      return;
    }

    try {
      const response = await api.post<{ following: boolean }>(`/users/${id}/follow`);
      const newFollowing = Boolean(response.data.following);
      setIsFollowing(newFollowing);
      setFollowersCount((previous) => Math.max(0, previous + (newFollowing ? 1 : -1)));
      toast.success(newFollowing ? 'Following creator' : 'Unfollowed creator');
    } catch (requestError) {
      toast.error(getErrorMessage(requestError, 'Failed to update follow'));
    }
  };

  const handleProfileUpdated = (updated: User) => {
    setProfileUser((previous) => (previous ? { ...previous, ...updated } : updated));
    if (isOwnProfile) updateUser(updated);
  };

  const handleBoardSaved = (savedBoard: Board) => {
    if (editingBoard) {
      setBoards((previous) =>
        previous.map((board) => (board.id === savedBoard.id ? { ...board, ...savedBoard } : board))
      );
    } else {
      setBoards((previous) => [savedBoard, ...previous]);
      setBoardsEnabled(true);
      setProfileUser((previous) =>
        previous ? { ...previous, boards_count: (previous.boards_count ?? 0) + 1 } : previous
      );
    }
    setEditingBoard(null);
  };

  const handlePinUpdate = (pinId: string, updates: Partial<Pin>) => {
    setPins((previous) =>
      previous.map((pin) => (pin.id === pinId ? { ...pin, ...updates } : pin))
    );
    setSavedPins((previous) =>
      previous.map((pin) => (pin.id === pinId ? { ...pin, ...updates } : pin))
    );
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="flex flex-col items-center animate-pulse">
          <div className="h-32 w-32 rounded-full bg-gray-200" />
          <div className="mt-6 h-7 w-48 rounded bg-gray-200" />
          <div className="mt-3 h-4 w-32 rounded bg-gray-200" />
          <div className="mt-8 flex gap-8">
            <div className="h-10 w-16 rounded bg-gray-200" />
            <div className="h-10 w-16 rounded bg-gray-200" />
            <div className="h-10 w-16 rounded bg-gray-200" />
          </div>
        </div>
      </div>
    );
  }

  if (!profileUser) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center px-4">
        <div className="text-center">
          <h2 className="mb-2 text-2xl font-bold text-gray-900">User not found</h2>
          <p className="mb-4 text-gray-600">{error || 'This account may no longer exist.'}</p>
          <Link
            to="/"
            className="rounded-full bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700"
          >
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  const displayPins = activeTab === 'created' ? pins : savedPins;

  return (
    <div className="min-h-screen bg-white">
      {/* Profile header */}
      <div className="mx-auto max-w-4xl px-4 pb-6 pt-10 sm:px-6 lg:px-8">
        <div className="flex flex-col items-center text-center">
          <Avatar
            src={profileUser.avatar_url}
            firstName={profileUser.first_name}
            lastName={profileUser.last_name}
            username={profileUser.username}
            size="xl"
            className="shadow-lg"
          />

          <h1 className="mt-5 text-3xl font-bold text-gray-900 sm:text-4xl">
            {profileUser.first_name} {profileUser.last_name}
          </h1>
          <p className="mt-1 text-gray-500">@{profileUser.username}</p>

          {profileUser.bio && (
            <p className="mt-3 max-w-xl whitespace-pre-wrap text-gray-700">{profileUser.bio}</p>
          )}

          <div className="mt-6 flex items-center gap-8 text-center">
            <div>
              <p className="text-xl font-bold text-gray-900">{formatCount(profileUser.pins_count ?? pins.length)}</p>
              <p className="text-sm text-gray-600">Pins</p>
            </div>
            <div>
              <p className="text-xl font-bold text-gray-900">{formatCount(boards.length)}</p>
              <p className="text-sm text-gray-600">Boards</p>
            </div>
            <button
              type="button"
              onClick={() => setFollowList('followers')}
              className="rounded-xl px-2 py-1 transition-colors hover:bg-gray-50"
            >
              <p className="text-xl font-bold text-gray-900">{formatCount(followersCount)}</p>
              <p className="text-sm text-gray-600">Followers</p>
            </button>
            <button
              type="button"
              onClick={() => setFollowList('following')}
              className="rounded-xl px-2 py-1 transition-colors hover:bg-gray-50"
            >
              <p className="text-xl font-bold text-gray-900">{formatCount(profileUser.following_count ?? 0)}</p>
              <p className="text-sm text-gray-600">Following</p>
            </button>
          </div>

          <div className="mt-6 flex items-center gap-3">
            {isOwnProfile ? (
              <button
                type="button"
                onClick={() => setShowEditProfile(true)}
                className="inline-flex items-center gap-2 rounded-full bg-gray-100 px-5 py-2.5 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-200"
              >
                <Settings size={17} />
                Edit profile
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFollow}
                className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition-colors ${
                  isFollowing
                    ? 'bg-gray-100 text-gray-800 hover:bg-gray-200'
                    : 'bg-red-600 text-white hover:bg-red-700'
                }`}
              >
                {isFollowing ? <UserMinus size={17} /> : <UserPlus size={17} />}
                {isFollowing ? 'Following' : 'Follow'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <div className="mx-auto flex max-w-4xl justify-center gap-6 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setActiveTab('created')}
            className={`border-b-2 px-1 py-4 text-sm font-semibold transition-colors ${
              activeTab === 'created'
                ? 'border-black text-black'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            Created ({pins.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('boards')}
            className={`border-b-2 px-1 py-4 text-sm font-semibold transition-colors ${
              activeTab === 'boards'
                ? 'border-black text-black'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            Boards ({boards.length})
          </button>
          {isOwnProfile && (
            <button
              type="button"
              onClick={() => setActiveTab('saved')}
              className={`border-b-2 px-1 py-4 text-sm font-semibold transition-colors ${
                activeTab === 'saved'
                  ? 'border-black text-black'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              Saved ({savedPins.length})
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="pb-8">
        {activeTab === 'boards' ? (
          <div className="mx-auto max-w-5xl px-4 pt-8 sm:px-6 lg:px-8">
            {!boardsEnabled && (
              <div className="mb-6 rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
                Boards are not enabled yet. Apply the latest database migration to start organizing Pins into boards.
              </div>
            )}

            {isOwnProfile && boardsEnabled && (
              <div className="mb-6 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setEditingBoard(null);
                    setShowBoardModal(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700"
                >
                  <Plus size={17} />
                  Create board
                </button>
              </div>
            )}

            {boards.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center text-gray-500">
                <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 text-2xl">
                  🗂️
                </div>
                <h3 className="mb-2 text-lg font-semibold text-gray-900">No boards yet</h3>
                <p className="text-sm">
                  {isOwnProfile
                    ? 'Create a board to organize the ideas you love.'
                    : "This creator doesn't have any public boards yet."}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {boards.map((board) => (
                  <div key={board.id} className="group relative">
                    <Link to={`/board/${board.id}`} className="block">
                      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-gray-100">
                        {board.cover_url ? (
                          <img
                            src={board.cover_url}
                            alt={board.name}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-gray-100 to-gray-200 text-4xl">
                            🗂️
                          </div>
                        )}
                        {board.is_private && (
                          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-xs font-medium text-white">
                            <Lock size={12} />
                            Private
                          </span>
                        )}
                      </div>
                      <div className="px-1 pt-2">
                        <h3 className="truncate font-semibold text-gray-900 group-hover:underline">
                          {board.name}
                        </h3>
                        <p className="text-xs text-gray-500">
                          {board.pins_count} {board.pins_count === 1 ? 'Pin' : 'Pins'}
                        </p>
                        {board.description && (
                          <p className="mt-1 line-clamp-2 text-xs text-gray-500">{board.description}</p>
                        )}
                      </div>
                    </Link>

                    {isOwnProfile && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBoard(board);
                          setShowBoardModal(true);
                        }}
                        className="absolute right-2 top-2 rounded-full bg-white/90 p-2 text-gray-700 shadow hover:bg-white"
                        aria-label={`Edit ${board.name}`}
                      >
                        <Pencil size={15} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : displayPins.length > 0 ? (
          <MasonryGrid pins={displayPins} onPinUpdate={handlePinUpdate} />
        ) : (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center text-gray-500">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 text-2xl">
              📌
            </div>
            <h3 className="mb-2 text-lg font-semibold text-gray-900">
              {activeTab === 'created' ? 'No Pins created yet' : 'No Pins saved yet'}
            </h3>
            <p className="text-sm">
              {activeTab === 'created'
                ? isOwnProfile
                  ? 'Create your first Pin to get started.'
                  : "This creator hasn't shared any Pins yet."
                : 'Save Pins you love and they will appear here.'}
            </p>
            {isOwnProfile && activeTab === 'created' && (
              <Link
                to="/create"
                className="mt-4 rounded-full bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                Create Pin
              </Link>
            )}
          </div>
        )}
      </div>

      {showEditProfile && (
        <EditProfileModal
          user={profileUser}
          onClose={() => setShowEditProfile(false)}
          onUpdated={handleProfileUpdated}
        />
      )}

      {showBoardModal && (
        <BoardModal
          board={editingBoard}
          onClose={() => {
            setShowBoardModal(false);
            setEditingBoard(null);
          }}
          onSaved={handleBoardSaved}
        />
      )}

      {followList && id && (
        <FollowListModal
          userId={id}
          type={followList}
          onClose={() => setFollowList(null)}
        />
      )}
    </div>
  );
};

export default ProfilePage;
