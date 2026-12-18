import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from '../lib/api';
import type { Board } from '../types';

interface BoardModalProps {
  board?: Board | null;
  onClose: () => void;
  onSaved: (board: Board) => void;
}

const BoardModal: React.FC<BoardModalProps> = ({ board, onClose, onSaved }) => {
  const [name, setName] = useState(board?.name || '');
  const [description, setDescription] = useState(board?.description || '');
  const [isPrivate, setIsPrivate] = useState(Boolean(board?.is_private));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error('Board name is required');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: trimmedName,
        description: description.trim(),
        is_private: isPrivate,
      };
      const response = board
        ? await api.patch<Board>(`/boards/${board.id}`, payload)
        : await api.post<Board>('/boards', payload);
      toast.success(board ? 'Board updated' : 'Board created');
      onSaved(response.data);
      onClose();
    } catch (error) {
      toast.error(getErrorMessage(error, board ? 'Failed to update board' : 'Failed to create board'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={board ? 'Edit board' : 'Create board'}
    >
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h2 className="text-lg font-semibold text-gray-900">
            {board ? 'Edit board' : 'Create board'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-gray-500 hover:bg-gray-100"
            aria-label="Close board dialog"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label htmlFor="board-name" className="block text-sm font-medium text-gray-700 mb-1">
              Name
            </label>
            <input
              id="board-name"
              type="text"
              required
              maxLength={50}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Like places to visit"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
            />
            <p className="mt-1 text-xs text-gray-500">{name.length}/50</p>
          </div>

          <div>
            <label htmlFor="board-description" className="block text-sm font-medium text-gray-700 mb-1">
              Description
            </label>
            <textarea
              id="board-description"
              rows={3}
              maxLength={300}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What is this board about?"
              className="w-full resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
            />
          </div>

          <label className="flex items-start gap-3 rounded-lg bg-gray-50 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(event) => setIsPrivate(event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-gray-300 text-red-600 focus:ring-red-500"
            />
            <span>
              <span className="block text-sm font-medium text-gray-900">Keep this board secret</span>
              <span className="block text-xs text-gray-500">
                Only you and people you share the board with can see it.
              </span>
            </span>
          </label>

          <div className="flex justify-end gap-3 border-t border-gray-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {saving && <Loader2 size={16} className="animate-spin" />}
              {board ? 'Save changes' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default BoardModal;
