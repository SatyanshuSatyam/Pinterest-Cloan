import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import InfiniteScroll from 'react-infinite-scroll-component';
import { Compass, Loader2, RefreshCw, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from '../lib/api';
import { CATEGORIES, getCategory } from '../lib/constants';
import { useAuth } from '../context/AuthContext';
import MasonryGrid from '../components/MasonryGrid';
import type { Pin, PinListResponse } from '../types';

const LIMIT = 20;

const HomePage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [pins, setPins] = useState<Pin[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(true);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);
  const requestIdRef = useRef(0);

  const searchQuery = searchParams.get('search') || '';
  const category = searchParams.get('category') || '';
  const feed = searchParams.get('feed') === 'following' ? 'following' : 'for-you';

  const fetchPins = useCallback(
    async (pageNum: number, reset = false) => {
      if (reset) {
        requestIdRef.current += 1;
      } else if (loadingRef.current) {
        return;
      }

      const requestId = requestIdRef.current;
      loadingRef.current = true;
      if (reset) setLoading(true);

      try {
        const params = new URLSearchParams({
          page: String(pageNum),
          limit: String(LIMIT),
        });
        if (searchQuery) params.set('search', searchQuery);
        if (category) params.set('category', category);
        if (feed === 'following') params.set('feed', 'following');

        const response = await api.get<PinListResponse>(`/pins?${params.toString()}`);
        if (requestId !== requestIdRef.current) return;

        const newPins = response.data.pins || [];
        setPins((previous) => (reset ? newPins : [...previous, ...newPins]));
        setHasMore(Boolean(response.data.hasMore));
        setPage(pageNum);
        setError(null);
      } catch (requestError) {
        if (requestId !== requestIdRef.current) return;
        setError(getErrorMessage(requestError, 'Failed to load Pins'));
      } finally {
        if (requestId === requestIdRef.current) {
          loadingRef.current = false;
          setLoading(false);
        }
      }
    },
    [searchQuery, category, feed]
  );

  useEffect(() => {
    setPins([]);
    setPage(1);
    setHasMore(true);
    setError(null);
    fetchPins(1, true);
  }, [fetchPins]);

  const loadMore = () => {
    if (!loadingRef.current && hasMore) {
      fetchPins(page + 1).catch(() => undefined);
    }
  };

  const handlePinUpdate = (pinId: string, updates: Partial<Pin>) => {
    setPins((previous) =>
      previous.map((pin) => (pin.id === pinId ? { ...pin, ...updates } : pin))
    );
  };

  const updateParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next);
  };

  const handleFeedChange = (nextFeed: 'for-you' | 'following') => {
    if (nextFeed === 'following' && !user) {
      toast.error('Log in to see Pins from people you follow');
      navigate('/login');
      return;
    }
    updateParam('feed', nextFeed === 'following' ? 'following' : null);
  };

  const activeCategory = category ? getCategory(category) : null;
  const isFollowingFeed = feed === 'following';

  const renderEmpty = () => {
    if (isFollowingFeed) {
      return (
        <div className="flex flex-col items-center justify-center py-20 text-center text-gray-500">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100">
            <Users size={28} />
          </div>
          <h3 className="mb-2 text-lg font-semibold text-gray-900">Nothing here yet</h3>
          <p className="mb-4 text-sm">Follow creators to see their newest Pins here.</p>
          <Link
            to="/explore"
            className="rounded-full bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700"
          >
            Explore ideas
          </Link>
        </div>
      );
    }

    return (
      <MasonryGrid
        pins={[]}
        emptyTitle={searchQuery ? 'No Pins found' : 'No Pins yet'}
        emptySubtitle={
          searchQuery
            ? 'Try searching for something else'
            : 'Be the first to share an idea by creating a Pin'
        }
      />
    );
  };

  return (
    <div className="min-h-screen bg-white">
      {/* Feed tabs and filters */}
      <div className="z-30 border-b border-gray-100 bg-white/95 backdrop-blur sm:sticky sm:top-16">
        <div className="mx-auto flex max-w-[1600px] items-center gap-2 overflow-x-auto px-3 py-2.5 sm:px-5 lg:px-8 no-scrollbar">
          <button
            type="button"
            onClick={() => handleFeedChange('for-you')}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
              !isFollowingFeed ? 'bg-black text-white' : 'text-gray-700 hover:bg-gray-100'
            }`}
          >
            For you
          </button>
          <button
            type="button"
            onClick={() => handleFeedChange('following')}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
              isFollowingFeed ? 'bg-black text-white' : 'text-gray-700 hover:bg-gray-100'
            }`}
          >
            Following
          </button>

          <span className="mx-1 h-5 w-px shrink-0 bg-gray-200" aria-hidden="true" />

          <button
            type="button"
            onClick={() => updateParam('category', null)}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
              !category ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            All
          </button>
          {CATEGORIES.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => updateParam('category', item.value)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                category === item.value
                  ? 'bg-gray-900 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              <span aria-hidden="true">{item.emoji}</span>
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Header */}
      {(searchQuery || activeCategory || isFollowingFeed) && (
        <div className="mx-auto max-w-[1600px] px-4 pt-6 sm:px-6 lg:px-8">
          <div className="flex items-start gap-3">
            {activeCategory && (
              <div
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-2xl ${activeCategory.gradient}`}
                aria-hidden="true"
              >
                {activeCategory.emoji}
              </div>
            )}
            <div>
              {searchQuery ? (
                <>
                  <h1 className="text-2xl font-bold text-gray-900">
                    Search results for “{searchQuery}”
                  </h1>
                  <p className="mt-1 text-sm text-gray-600">
                    {loading ? 'Searching...' : `${pins.length} ${pins.length === 1 ? 'Pin' : 'Pins'} found`}
                  </p>
                </>
              ) : activeCategory ? (
                <>
                  <h1 className="text-2xl font-bold text-gray-900">{activeCategory.label}</h1>
                  <p className="mt-1 text-sm text-gray-600">Ideas and inspiration for {activeCategory.label.toLowerCase()}</p>
                </>
              ) : (
                <>
                  <h1 className="text-2xl font-bold text-gray-900">Following</h1>
                  <p className="mt-1 text-sm text-gray-600">The latest Pins from creators you follow</p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {error && pins.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600">
            <RefreshCw size={24} />
          </div>
          <h3 className="mb-2 text-lg font-semibold text-gray-900">Couldn't load Pins</h3>
          <p className="mb-4 max-w-sm text-sm text-gray-600">{error}</p>
          <button
            type="button"
            onClick={() => fetchPins(1, true)}
            className="inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700"
          >
            <RefreshCw size={16} />
            Try again
          </button>
        </div>
      ) : loading && pins.length === 0 ? (
        <div className="mx-auto grid max-w-[1600px] grid-cols-2 gap-4 px-3 py-8 sm:px-5 md:grid-cols-3 lg:grid-cols-4 lg:px-8 xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, index) => (
            <div key={index} className="animate-pulse">
              <div
                className="w-full rounded-2xl bg-gray-200"
                style={{ height: `${180 + (index % 4) * 60}px` }}
              />
              <div className="mt-2 h-3 w-3/4 rounded bg-gray-200" />
              <div className="mt-2 h-3 w-1/2 rounded bg-gray-200" />
            </div>
          ))}
        </div>
      ) : pins.length === 0 ? (
        renderEmpty()
      ) : (
        <InfiniteScroll
          dataLength={pins.length}
          next={loadMore}
          hasMore={hasMore}
          loader={
            <div className="flex items-center justify-center gap-2 py-8 text-gray-500">
              <Loader2 size={18} className="animate-spin" />
              Loading more Pins...
            </div>
          }
          endMessage={
            <div className="flex flex-col items-center gap-2 py-10 text-center text-gray-500">
              <Compass size={22} />
              <p className="text-sm">You've seen all the Pins!</p>
            </div>
          }
        >
          <MasonryGrid pins={pins} onPinUpdate={handlePinUpdate} />
        </InfiniteScroll>
      )}
    </div>
  );
};

export default HomePage;
