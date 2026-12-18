import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2, Search as SearchIcon, Users } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { CATEGORIES } from '../lib/constants';
import Avatar from '../components/Avatar';
import MasonryGrid from '../components/MasonryGrid';
import type { Pin, PinListResponse, User } from '../types';

type SearchTab = 'all' | 'pins' | 'people';

const SearchPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const query = (searchParams.get('q') || '').trim();
  const [pins, setPins] = useState<Pin[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<SearchTab>('all');

  useEffect(() => {
    if (!query) {
      setPins([]);
      setUsers([]);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      api.get<PinListResponse>('/pins', { params: { search: query, limit: 40 } }),
      api.get<{ users: User[] }>('/users/search', { params: { q: query, limit: 12 } }),
    ])
      .then(([pinsResponse, usersResponse]) => {
        if (cancelled) return;
        setPins(pinsResponse.data.pins || []);
        setUsers(usersResponse.data.users || []);
      })
      .catch((requestError) => {
        if (!cancelled) setError(getErrorMessage(requestError, 'Search failed'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [query]);

  const handlePinUpdate = (pinId: string, updates: Partial<Pin>) => {
    setPins((previous) =>
      previous.map((pin) => (pin.id === pinId ? { ...pin, ...updates } : pin))
    );
  };

  if (!query) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-600">
          <SearchIcon size={28} />
        </div>
        <h1 className="mb-2 text-2xl font-bold text-gray-900">Search for ideas</h1>
        <p className="mb-8 text-gray-600">Find Pins, creators and inspiration for your next project.</p>
        <div className="flex flex-wrap justify-center gap-2">
          {CATEGORIES.map((category) => (
            <Link
              key={category.value}
              to={`/?category=${category.value}`}
              className="rounded-full bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200"
            >
              {category.emoji} {category.label}
            </Link>
          ))}
        </div>
      </div>
    );
  }

  const tabs: Array<{ value: SearchTab; label: string; count?: number }> = [
    { value: 'all', label: 'All' },
    { value: 'pins', label: 'Pins', count: pins.length },
    { value: 'people', label: 'People', count: users.length },
  ];

  const showPins = tab === 'all' || tab === 'pins';
  const showPeople = tab === 'all' || tab === 'people';

  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto max-w-[1600px] px-4 pt-6 sm:px-6 lg:px-8">
        <h1 className="text-2xl font-bold text-gray-900">
          Results for “{query}”
        </h1>
        <p className="mt-1 text-sm text-gray-600">
          {loading ? 'Searching...' : `${pins.length} Pins · ${users.length} people`}
        </p>

        <div className="mt-4 flex gap-2 border-b border-gray-100 pb-3">
          {tabs.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setTab(item.value)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                tab === item.value ? 'bg-black text-white' : 'text-gray-700 hover:bg-gray-100'
              }`}
            >
              {item.label}
              {typeof item.count === 'number' && (
                <span className="ml-1 opacity-70">({item.count})</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-20 text-gray-500">
          <Loader2 size={20} className="animate-spin" />
          Searching for Pins...
        </div>
      ) : error ? (
        <div className="mx-auto max-w-md px-4 py-20 text-center">
          <p className="mb-4 text-gray-600">{error}</p>
          <Link to="/" className="font-medium text-red-600 hover:underline">
            Back to home
          </Link>
        </div>
      ) : pins.length === 0 && users.length === 0 ? (
        <div className="mx-auto max-w-md px-4 py-20 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 text-2xl">
            🔍
          </div>
          <h2 className="mb-2 text-lg font-semibold text-gray-900">No results found</h2>
          <p className="text-sm text-gray-600">
            Try a different search term or explore categories on the home page.
          </p>
        </div>
      ) : (
        <>
          {showPeople && users.length > 0 && (
            <section className="mx-auto max-w-[1600px] px-4 pt-6 sm:px-6 lg:px-8" aria-label="People">
              <div className="mb-4 flex items-center gap-2">
                <Users size={20} className="text-gray-700" />
                <h2 className="text-lg font-semibold text-gray-900">People</h2>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {users.map((person) => (
                  <Link
                    key={person.id}
                    to={`/user/${person.id}`}
                    className="flex items-center gap-3 rounded-2xl border border-gray-100 p-3 transition-colors hover:bg-gray-50"
                  >
                    <Avatar
                      src={person.avatar_url}
                      firstName={person.first_name}
                      lastName={person.last_name}
                      username={person.username}
                      size="lg"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-gray-900">
                        {person.first_name} {person.last_name}
                      </p>
                      <p className="truncate text-sm text-gray-500">@{person.username}</p>
                      {person.bio && (
                        <p className="mt-0.5 truncate text-xs text-gray-500">{person.bio}</p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {showPins && (
            <section aria-label="Pins">
              {pins.length > 0 ? (
                <>
                  {showPeople && users.length > 0 && (
                    <div className="mx-auto max-w-[1600px] px-4 pt-8 sm:px-6 lg:px-8">
                      <h2 className="text-lg font-semibold text-gray-900">Pins</h2>
                    </div>
                  )}
                  <MasonryGrid pins={pins} onPinUpdate={handlePinUpdate} />
                </>
              ) : (
                <div className="py-16 text-center text-sm text-gray-500">No Pins matched your search.</div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
};

export default SearchPage;
