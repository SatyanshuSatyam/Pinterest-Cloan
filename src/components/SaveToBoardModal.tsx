import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Plus, X, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Board } from '../types';

interface SaveToBoardModalProps {
  pinId: string;
  isSaved: boolean;
  onClose: () => void;
  onSaved: (saved: boolean) => void;
}

const SaveToBoardModal: React.FC<SaveToBoardModalProps> = ({
  pinId,
  isSaved,
  onClose,
  onSaved,
}) => {
  const { user } = useAuth();
  const [boards, setBoards] = useState<Board[]>([]);
  const [boardsEnabled, setBoardsEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [selectedBoardId, setSelectedBoardId] = useState<string>('');
  const [newBoardName, setNewBoardName] = useState('');
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchBoards = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const response = await api.get<{ boards: Board[]; enabled?: boolean }>(
        `/boards/user/${user.id}`
      );
      setBoards(response.data.boards || []);
      setBoardsEnabled(response.data.enabled !== false);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to load boards'));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchBoards();
  }, [fetchBoards]);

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

  const handleCreateBoard = async () => {
    const name = newBoardName.trim();
    if (!name) {
      toast.error('Please enter a board name');
      return;
    }

    setCreatingBoard(true);
    try {
      const response = await api.post<Board>('/boards', { name });
      setBoards((previous) => [response.data, ...previous]);
      setSelectedBoardId(response.data.id);
      setNewBoardName('');
      toast.success('Board created');
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to create board'));
    } finally {
      setCreatingBoard(false);
    }
  };

  const savePin = async (boardId?: string) => {
    setSaving(true);
    try {
      const response = await api.post<{ saved: boolean; boardId?: string | null }>(
        `/pins/${pinId}/save`,
        boardId ? { boardId } : {}
      );
      const saved = Boolean(response.data.saved);
      onSaved(saved);
      toast.success(saved ? 'Pin saved!' : 'Pin removed from saves');
      onClose();
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to save pin'));
    } finally {
      setSaving(false);
    }
  };

  if (!user) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Save pin to board"
    >
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden animate-fade-in">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-900">Save to board</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900"
            aria-label="Close save dialog"
          >
            <X size={20} />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-3">
          {loading ? (
            <div className="flex items-center justify-center py-10 text-gray-500">
              <Loader2 className="animate-spin mr-2" size={20} />
              Loading boards...
            </div>
          ) : !boardsEnabled ? (
            <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
              Boards are not enabled yet. You can still save this Pin to your quick saves.
            </div>
          ) : boards.length === 0 ? (
            <div className="rounded-xl bg-gray-50 p-6 text-center text-sm text-gray-600">
              You don't have any boards yet. Create one below to organize your Pins.
            </div>
          ) : (
            <div className="space-y-1">
              {boards.map((board) => {
                const selected = selectedBoardId === board.id;
                return (
                  <button
                    key={board.id}
                    type="button"
                    onClick={() => setSelectedBoardId(board.id)}
                    className={`flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors ${
                      selected ? 'bg-red-50 ring-2 ring-red-500' : 'hover:bg-gray-50'
                    }`}
                  >
                    {board.cover_url ? (
                      <img
                        src={board.cover_url}
                        alt=""
                        className="h-12 w-12 rounded-lg object-cover bg-gray-200"
                      />
                    ) : (
                      <div className="h-12 w-12 rounded-lg bg-gray-200 flex items-center justify-center text-lg">
                        📌
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-gray-900">{board.name}</p>
                      <p className="text-xs text-gray-500">
                        {board.pins_count} {board.pins_count === 1 ? 'Pin' : 'Pins'}
                        {board.is_private ? ' · Private' : ''}
                      </p>
                    </div>
                    {selected && <Check size={20} className="text-red-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {boardsEnabled && (
          <div className="border-t border-gray-100 p-4">
            <div className="flex gap-2">
              <input
                type="text"
                value={newBoardName}
                onChange={(event) => setNewBoardName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleCreateBoard();
                  }
                }}
                maxLength={50}
                placeholder="Create a new board"
                className="flex-1 rounded-full border border-gray-300 px-4 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
                aria-label="New board name"
              />
              <button
                type="button"
                onClick={handleCreateBoard}
                disabled={creatingBoard || !newBoardName.trim()}
                className="inline-flex items-center gap-1 rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-black disabled:opacity-50"
              >
                {creatingBoard ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                Create
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-gray-100 bg-gray-50 px-5 py-4">
          {isSaved ? (
            <button
              type="button"
              onClick={() => savePin()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-red-600 disabled:opacity-50"
            >
              <Trash2 size={16} />
              Remove from saved
            </button>
          ) : (
            <span className="text-xs text-gray-500">Choose a board or quick save</span>
          )}

          <div className="flex items-center gap-2">
            {selectedBoardId ? (
              <button
                type="button"
                onClick={() => savePin(selectedBoardId)}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {saving && <Loader2 size={16} className="animate-spin" />}
                Save
              </button>
            ) : isSaved ? (
              <span className="text-xs text-gray-500">Select a board to move this Pin</span>
            ) : (
              <button
                type="button"
                onClick={() => savePin()}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-full bg-gray-900 px-5 py-2 text-sm font-semibold text-white hover:bg-black disabled:opacity-50"
              >
                {saving && <Loader2 size={16} className="animate-spin" />}
                Quick save
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SaveToBoardModal;
