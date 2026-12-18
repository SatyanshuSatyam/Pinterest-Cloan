import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Link as LinkIcon, Loader2, Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from '../lib/api';
import { CATEGORIES } from '../lib/constants';
import { useAuth } from '../context/AuthContext';
import type { Board, BoardListResponse, Pin } from '../types';

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const CreatePinPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    link: '',
    category: 'general',
  });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [boards, setBoards] = useState<Board[]>([]);
  const [selectedBoardId, setSelectedBoardId] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    api
      .get<BoardListResponse>(`/boards/user/${user.id}`)
      .then((response) => {
        if (cancelled) return;
        if (response.data.enabled !== false) setBoards(response.data.boards || []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const validateAndSetFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file');
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      toast.error('File size must be less than 5MB');
      return;
    }

    setSelectedFile(file);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) validateAndSetFile(file);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) validateAndSetFile(file);
  };

  const handleRemoveFile = () => {
    setSelectedFile(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
  };

  const handleChange = (
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    setFormData((previous) => ({
      ...previous,
      [event.target.name]: event.target.value,
    }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!selectedFile) {
      toast.error('Please select an image');
      return;
    }
    if (!formData.title.trim()) {
      toast.error('Please enter a title');
      return;
    }

    setLoading(true);
    try {
      const submitData = new FormData();
      submitData.append('image', selectedFile);
      submitData.append('title', formData.title.trim());
      submitData.append('description', formData.description.trim());
      submitData.append('link', formData.link.trim());
      submitData.append('category', formData.category);

      const response = await api.post<{ pin: Pin }>('/pins', submitData);
      const createdPin = response.data.pin;

      if (selectedBoardId) {
        try {
          await api.post(`/pins/${createdPin.id}/save`, { boardId: selectedBoardId });
        } catch {
          toast('Pin created, but it could not be saved to the selected board');
        }
      }

      toast.success('Pin created successfully!');
      navigate(`/pin/${createdPin.id}`);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to create Pin'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 py-8">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div className="overflow-hidden rounded-2xl bg-white shadow-md">
          <div className="border-b border-gray-100 px-6 py-4">
            <h1 className="text-2xl font-bold text-gray-900">Create Pin</h1>
            <p className="mt-1 text-sm text-gray-500">Share an idea with the Pixlery community.</p>
          </div>

          <form onSubmit={handleSubmit}>
            <div className="p-6">
              <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
                {/* Image upload */}
                <div>
                  <label className="mb-3 block text-sm font-medium text-gray-700">
                    Upload image *
                  </label>

                  {!previewUrl ? (
                    <div
                      onDragOver={(event) => {
                        event.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={handleDrop}
                      className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
                        isDragging
                          ? 'border-red-500 bg-red-50'
                          : 'border-gray-300 hover:border-gray-400'
                      }`}
                    >
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleFileSelect}
                        className="hidden"
                        id="image-upload"
                      />
                      <label htmlFor="image-upload" className="flex cursor-pointer flex-col items-center">
                        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-gray-100">
                          <Upload className="h-6 w-6 text-gray-400" />
                        </div>
                        <p className="mb-2 text-lg font-medium text-gray-900">
                          Choose a file or drag and drop
                        </p>
                        <p className="mb-4 text-sm text-gray-500">
                          We recommend high-quality JPG, PNG, GIF or WebP less than 5MB
                        </p>
                        <span className="rounded-full bg-red-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700">
                          Select image
                        </span>
                      </label>
                    </div>
                  ) : (
                    <div className="relative">
                      <img
                        src={previewUrl}
                        alt="Selected preview"
                        className="h-72 w-full rounded-2xl bg-gray-100 object-contain"
                      />
                      <button
                        type="button"
                        onClick={handleRemoveFile}
                        className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
                        aria-label="Remove selected image"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Fields */}
                <div className="space-y-6">
                  <div>
                    <label htmlFor="title" className="mb-2 block text-sm font-medium text-gray-700">
                      Title *
                    </label>
                    <input
                      type="text"
                      id="title"
                      name="title"
                      required
                      value={formData.title}
                      onChange={handleChange}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
                      placeholder="Add your title"
                      maxLength={100}
                    />
                    <p className="mt-1 text-xs text-gray-500">{formData.title.length}/100 characters</p>
                  </div>

                  <div>
                    <label
                      htmlFor="description"
                      className="mb-2 block text-sm font-medium text-gray-700"
                    >
                      Description
                    </label>
                    <textarea
                      id="description"
                      name="description"
                      rows={4}
                      value={formData.description}
                      onChange={handleChange}
                      className="w-full resize-none rounded-lg border border-gray-300 px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
                      placeholder="Tell everyone what your Pin is about"
                      maxLength={500}
                    />
                    <p className="mt-1 text-xs text-gray-500">
                      {formData.description.length}/500 characters
                    </p>
                  </div>

                  <div>
                    <label htmlFor="link" className="mb-2 block text-sm font-medium text-gray-700">
                      <LinkIcon size={15} className="mr-1 inline" />
                      Destination link
                    </label>
                    <input
                      type="url"
                      id="link"
                      name="link"
                      value={formData.link}
                      onChange={handleChange}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
                      placeholder="https://example.com"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="category"
                      className="mb-2 block text-sm font-medium text-gray-700"
                    >
                      Category
                    </label>
                    <select
                      id="category"
                      name="category"
                      value={formData.category}
                      onChange={handleChange}
                      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
                    >
                      {CATEGORIES.map((category) => (
                        <option key={category.value} value={category.value}>
                          {category.emoji} {category.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {boards.length > 0 && (
                    <div>
                      <label
                        htmlFor="board"
                        className="mb-2 block text-sm font-medium text-gray-700"
                      >
                        Save to board
                      </label>
                      <select
                        id="board"
                        value={selectedBoardId}
                        onChange={(event) => setSelectedBoardId(event.target.value)}
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-red-500 outline-none"
                      >
                        <option value="">No board (just create the Pin)</option>
                        {boards.map((board) => (
                          <option key={board.id} value={board.id}>
                            {board.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 border-t border-gray-100 bg-gray-50 px-6 py-4">
              <button
                type="button"
                onClick={() => navigate(-1)}
                className="rounded-full border border-gray-300 bg-white px-5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !selectedFile || !formData.title.trim()}
                className="inline-flex items-center gap-2 rounded-full bg-red-600 px-6 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    Creating...
                  </>
                ) : (
                  'Create Pin'
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default CreatePinPage;
