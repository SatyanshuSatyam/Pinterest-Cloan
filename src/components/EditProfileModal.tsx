import React, { useEffect, useState } from 'react';
import { Loader2, Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from '../lib/api';
import Avatar from './Avatar';
import type { User } from '../types';

interface EditProfileModalProps {
  user: User;
  onClose: () => void;
  onUpdated: (user: User) => void;
}

const EditProfileModal: React.FC<EditProfileModalProps> = ({ user, onClose, onUpdated }) => {
  const [formData, setFormData] = useState({
    first_name: user.first_name || '',
    last_name: user.last_name || '',
    username: user.username || '',
    bio: user.bio || '',
  });
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    };
  }, [avatarPreview]);

  const handleAvatarChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image must be less than 5MB');
      return;
    }
    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const username = formData.username.trim();
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      toast.error('Username must be 3-20 characters (letters, numbers, underscores)');
      return;
    }
    if (!formData.first_name.trim() || !formData.last_name.trim()) {
      toast.error('First and last name are required');
      return;
    }

    setSaving(true);
    try {
      let latestUser = user;

      if (avatarFile) {
        const avatarData = new FormData();
        avatarData.append('avatar', avatarFile);
        const avatarResponse = await api.post<{ user: User }>(`/users/${user.id}/avatar`, avatarData);
        latestUser = avatarResponse.data.user;
      }

      const response = await api.patch<{ user: User }>(`/users/${user.id}`, {
        first_name: formData.first_name.trim(),
        last_name: formData.last_name.trim(),
        username,
        bio: formData.bio.trim(),
      });

      const updated = { ...latestUser, ...response.data.user };
      onUpdated(updated);
      toast.success('Profile updated');
      onClose();
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to update profile'));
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
      aria-label="Edit profile"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h2 className="text-lg font-semibold text-gray-900">Edit profile</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-gray-500 hover:bg-gray-100"
            aria-label="Close edit profile"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          <div className="flex items-center gap-4">
            {avatarPreview ? (
              <img
                src={avatarPreview}
                alt="Avatar preview"
                className="w-20 h-20 rounded-full object-cover bg-gray-200"
              />
            ) : (
              <Avatar
                src={user.avatar_url}
                firstName={formData.first_name}
                lastName={formData.last_name}
                username={formData.username}
                size="xl"
                className="!w-20 !h-20 !text-2xl"
              />
            )}
            <div>
              <label
                htmlFor="avatar-upload"
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                <Upload size={16} />
                Change photo
              </label>
              <input
                id="avatar-upload"
                type="file"
                accept="image/*"
                onChange={handleAvatarChange}
                className="hidden"
              />
              <p className="mt-1 text-xs text-gray-500">JPG, PNG, GIF or WebP up to 5MB</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-first-name" className="block text-sm font-medium text-gray-700 mb-1">
                First name
              </label>
              <input
                id="edit-first-name"
                type="text"
                required
                maxLength={50}
                value={formData.first_name}
                onChange={(event) =>
                  setFormData((previous) => ({ ...previous, first_name: event.target.value }))
                }
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
              />
            </div>
            <div>
              <label htmlFor="edit-last-name" className="block text-sm font-medium text-gray-700 mb-1">
                Last name
              </label>
              <input
                id="edit-last-name"
                type="text"
                required
                maxLength={50}
                value={formData.last_name}
                onChange={(event) =>
                  setFormData((previous) => ({ ...previous, last_name: event.target.value }))
                }
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="edit-username" className="block text-sm font-medium text-gray-700 mb-1">
              Username
            </label>
            <input
              id="edit-username"
              type="text"
              required
              maxLength={20}
              value={formData.username}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, username: event.target.value }))
              }
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
            />
            <p className="mt-1 text-xs text-gray-500">3-20 characters, letters, numbers and underscores</p>
          </div>

          <div>
            <label htmlFor="edit-bio" className="block text-sm font-medium text-gray-700 mb-1">
              Bio
            </label>
            <textarea
              id="edit-bio"
              rows={3}
              maxLength={300}
              value={formData.bio}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, bio: event.target.value }))
              }
              className="w-full resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
              placeholder="Tell people a little about yourself"
            />
            <p className="mt-1 text-xs text-gray-500">{formData.bio.length}/300</p>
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

export default EditProfileModal;
