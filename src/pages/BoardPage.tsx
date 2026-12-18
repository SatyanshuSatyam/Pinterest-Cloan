import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Lock, Pencil, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import Avatar from '../components/Avatar';
import BoardModal from '../components/BoardModal';
import MasonryGrid from '../components/MasonryGrid';
import type { Board, Pin } from '../types';

const BoardPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [board, setBoard] = useState<Board | null>(null);
  const [pins, setPins] = useState<Pin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const fetchBoard = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const response = await api.get<{ board: Board; pins: Pin[] }>(`/boards/${id}`);
      setBoard(response.data.board);
      setPins(response.data.pins || []);
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Board not found'));
      setBoard(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchBoard();
  }, [fetchBoard]);

  const handlePinUpdate = (pinId: string, updates: Partial<Pin>) => {
    setPins((previous) =>
      previous.map((pin) => (pin.id === pinId ? { ...pin, ...updates } : pin))
    );
  };

  const handleBoardUpdated = (updated: Board) => {
    setBoard((previous) => (previous ? { ...previous, ...updated } : updated));
  };

  const handleDelete = async () => {
    if (!board) return;
    if (!window.confirm(`Delete the board "${board.name}"? The Pins themselves will not be deleted.`)) {
      return;
    }

    setDeleting(true);
    try {
      await api.delete(`/boards/${board.id}`);
      toast.success('Board deleted');
      navigate(`/user/${user?.id || board.user_id}`);
    } catch (requestError) {
      toast.error(getErrorMessage(requestError, 'Failed to delete board'));
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-gray-500">
        <Loader2 size={22} className="mr-2 animate-spin" />
        Loading board...
      </div>
    );
  }

  if (!board) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center px-4">
        <div className="text-center">
          <h2 className="mb-2 text-2xl font-bold text-gray-900">Board not found</h2>
          <p className="mb-4 text-gray-600">{error || 'This board may be private or removed.'}</p>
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

  const owner = board.users;
  const isOwner = Boolean(user && user.id === board.user_id);
  const coverUrl = board.cover_url || pins[0]?.image_url;

  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto max-w-5xl px-4 pt-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
          <div className="h-40 w-full overflow-hidden rounded-2xl bg-gray-100 sm:w-56 shrink-0">
            {coverUrl ? (
              <img src={coverUrl} alt={board.name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-gray-100 to-gray-200 text-5xl">
                🗂️
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="text-3xl font-bold text-gray-900">{board.name}</h1>
              {board.is_private && (
                <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700">
                  <Lock size={12} />
                  Private
                </span>
              )}
            </div>

            {board.description && (
              <p className="mt-2 whitespace-pre-wrap text-gray-700">{board.description}</p>
            )}

            <p className="mt-3 text-sm text-gray-500">
              {board.pins_count ?? pins.length} {pins.length === 1 ? 'Pin' : 'Pins'}
            </p>

            {owner && (
              <Link
                to={`/user/${owner.id}`}
                className="mt-3 inline-flex items-center gap-2 rounded-full pr-3 hover:bg-gray-50"
              >
                <Avatar
                  src={owner.avatar_url}
                  firstName={owner.first_name}
                  lastName={owner.last_name}
                  username={owner.username}
                  size="sm"
                />
                <span className="text-sm font-medium text-gray-800">
                  {owner.first_name} {owner.last_name}
                </span>
              </Link>
            )}

            {isOwner && (
              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowEditModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-200"
                >
                  <Pencil size={16} />
                  Edit board
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  {deleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                  Delete
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {pins.length > 0 ? (
        <MasonryGrid pins={pins} onPinUpdate={handlePinUpdate} />
      ) : (
        <div className="flex flex-col items-center justify-center px-4 py-20 text-center text-gray-500">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 text-2xl">
            📌
          </div>
          <h3 className="mb-2 text-lg font-semibold text-gray-900">No Pins in this board yet</h3>
          <p className="text-sm">
            {isOwner
              ? 'Save Pins from your home feed to add them to this board.'
              : "This board doesn't have any Pins yet."}
          </p>
        </div>
      )}

      {showEditModal && (
        <BoardModal
          board={board}
          onClose={() => setShowEditModal(false)}
          onSaved={handleBoardUpdated}
        />
      )}
    </div>
  );
};

export default BoardPage;
