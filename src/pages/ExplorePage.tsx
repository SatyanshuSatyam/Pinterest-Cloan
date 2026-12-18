import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Loader2 } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { CATEGORIES } from '../lib/constants';
import MasonryGrid from '../components/MasonryGrid';
import type { Pin, PinListResponse } from '../types';

const ExplorePage: React.FC = () => {
  const [pins, setPins] = useState<Pin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTrending = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.get<PinListResponse>('/pins', {
        params: { page: 1, limit: 20 },
      });
      setPins(response.data.pins || []);
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Failed to load trending Pins'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTrending();
  }, [fetchTrending]);

  const handlePinUpdate = (pinId: string, updates: Partial<Pin>) => {
    setPins((previous) =>
      previous.map((pin) => (pin.id === pinId ? { ...pin, ...updates } : pin))
    );
  };

  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto max-w-[1600px] px-4 pt-8 sm:px-6 lg:px-8">
        <h1 className="text-3xl font-bold text-gray-900">Explore</h1>
        <p className="mt-2 text-gray-600">Browse ideas by category and find your next inspiration.</p>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {CATEGORIES.map((category) => (
            <Link
              key={category.value}
              to={`/?category=${category.value}`}
              className={`group relative flex h-28 flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br p-4 text-white shadow-sm transition-transform hover:-translate-y-0.5 hover:shadow-md ${category.gradient}`}
            >
              <span className="text-3xl" aria-hidden="true">
                {category.emoji}
              </span>
              <span className="flex items-center justify-between text-sm font-semibold">
                {category.label}
                <ArrowRight
                  size={16}
                  className="opacity-0 transition-opacity group-hover:opacity-100"
                />
              </span>
            </Link>
          ))}
        </div>

        <div className="mt-10 flex items-center justify-between">
          <h2 className="text-xl font-bold text-gray-900">Fresh ideas</h2>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-20 text-gray-500">
          <Loader2 size={20} className="animate-spin" />
          Loading ideas...
        </div>
      ) : error ? (
        <div className="mx-auto max-w-md px-4 py-16 text-center">
          <p className="mb-4 text-gray-600">{error}</p>
          <button
            type="button"
            onClick={fetchTrending}
            className="rounded-full bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700"
          >
            Try again
          </button>
        </div>
      ) : (
        <MasonryGrid
          pins={pins}
          onPinUpdate={handlePinUpdate}
          emptyTitle="No Pins to explore yet"
          emptySubtitle="Create a Pin to get the inspiration started"
        />
      )}
    </div>
  );
};

export default ExplorePage;
