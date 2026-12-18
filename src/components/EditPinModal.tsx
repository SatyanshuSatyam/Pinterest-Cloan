import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from '../lib/api';
import { CATEGORIES } from '../lib/constants';
import type { Pin } from '../types';

interface EditPinModalProps {
  pin: Pin;
  onClose: () => void;
  onUpdated: (pin: Pin) => void;
}

const EditPinModal: React.FC<EditPinModalProps> = ({ pin, onClose, onUpdated }) => {
  const [formData, setFormData] = useState({
    title: pin.title || '',
    description: pin.description || '',
    link: pin.link || '',
    category: pin.category || 'general',
  });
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
    if (!formData.title.trim()) {
      toast.error('Title is required');
      return;
    }

    setSaving(true);
    try {
      const response = await api.patch<Pin>(`/pins/${pin.id}`, {
        title: formData.title.trim(),
        description: formData.description.trim(),
        link: formData.link.trim(),
        category: formData.category,
      });
      onUpdated(response.data);
      toast.success('Pin updated');
      onClose();
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to update pin'));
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
      aria-label="Edit pin"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h2 className="text-lg font-semibold text-gray-900">Edit Pin</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-gray-500 hover:bg-gray-100"
            aria-label="Close edit pin"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label htmlFor="edit-pin-title" className="block text-sm font-medium text-gray-700 mb-1">
              Title
            </label>
            <input
              id="edit-pin-title"
              type="text"
              required
              maxLength={100}
              value={formData.title}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, title: event.target.value }))
              }
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
            />
            <p className="mt-1 text-xs text-gray-500">{formData.title.length}/100</p>
          </div>

          <div>
            <label
              htmlFor="edit-pin-description"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              Description
            </label>
            <textarea
              id="edit-pin-description"
              rows={3}
              maxLength={500}
              value={formData.description}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, description: event.target.value }))
              }
              className="w-full resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
            />
          </div>

          <div>
            <label htmlFor="edit-pin-link" className="block text-sm font-medium text-gray-700 mb-1">
              Destination link
            </label>
            <input
              id="edit-pin-link"
              type="url"
              value={formData.link}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, link: event.target.value }))
              }
              placeholder="https://example.com"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="edit-pin-category"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              Category
            </label>
            <select
              id="edit-pin-category"
              value={formData.category}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, category: event.target.value }))
              }
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
            >
              {CATEGORIES.map((category) => (
                <option key={category.value} value={category.value}>
                  {category.emoji} {category.label}
                </option>
              ))}
            </select>
          </div>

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
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {saving && <Loader2 size={16} className="animate-spin" />}
              Save changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditPinModal;
