import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Compass,
  Home,
  LogOut,
  Menu,
  Plus,
  Search,
  User as UserIcon,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import Avatar from './Avatar';

const Navbar: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchQuery, setSearchQuery] = useState('');
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  useEffect(() => {
    if (location.pathname === '/search') {
      const q = new URLSearchParams(location.search).get('q') || '';
      setSearchQuery(q);
    }
  }, [location.pathname, location.search]);

  useEffect(() => {
    setIsMenuOpen(false);
  }, [location.pathname, location.search]);

  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const query = searchQuery.trim();
    if (query) {
      navigate(`/search?q=${encodeURIComponent(query)}`);
      setIsMenuOpen(false);
    }
  };

  const handleLogout = () => {
    logout();
    toast.success('Logged out successfully');
    navigate('/');
    setIsMenuOpen(false);
  };

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  };

  const navLinkClasses = (path: string) =>
    `flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium transition-colors ${
      isActive(path)
        ? 'bg-black text-white'
        : 'text-gray-700 hover:bg-gray-100'
    }`;

  return (
    <>
      <header className="sticky top-0 z-50 bg-white shadow-sm">
        <div className="mx-auto max-w-[1600px] px-3 sm:px-5 lg:px-6">
          <div className="flex h-16 items-center justify-between gap-2">
            {/* Logo */}
            <Link
              to="/"
              className="flex shrink-0 items-center gap-2 text-lg font-bold text-red-600 transition-colors hover:text-red-700 sm:text-xl"
              aria-label="Pixlery home"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-red-600 text-base font-bold text-white">
                P
              </span>
              <span className="hidden sm:block">Pixlery</span>
            </Link>

            {/* Desktop navigation */}
            <div className="hidden items-center gap-1 md:flex">
              <Link to="/" className={navLinkClasses('/')}>
                <Home size={19} />
                <span>Home</span>
              </Link>
              <Link to="/explore" className={navLinkClasses('/explore')}>
                <Compass size={19} />
                <span>Explore</span>
              </Link>
              {user && (
                <Link to="/create" className={navLinkClasses('/create')}>
                  <Plus size={19} />
                  <span>Create</span>
                </Link>
              )}
            </div>

            {/* Search */}
            <form onSubmit={handleSearch} className="hidden max-w-2xl flex-1 sm:block" role="search">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400"
                  size={19}
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search for ideas, people or Pins"
                  aria-label="Search"
                  className="w-full rounded-full border border-transparent bg-gray-100 py-2.5 pl-11 pr-4 text-sm text-gray-900 outline-none transition-all focus:border-gray-300 focus:bg-white focus:ring-2 focus:ring-red-500/20"
                />
              </div>
            </form>

            {/* Desktop user menu */}
            <div className="hidden shrink-0 items-center gap-2 md:flex">
              {user ? (
                <>
                  <Link
                    to={`/user/${user.id}`}
                    className="flex max-w-[180px] items-center gap-2 rounded-full p-1 pr-3 transition-colors hover:bg-gray-100"
                  >
                    <Avatar
                      src={user.avatar_url}
                      firstName={user.first_name}
                      lastName={user.last_name}
                      username={user.username}
                      size="sm"
                    />
                    <span className="hidden truncate text-sm font-medium text-gray-800 lg:inline">
                      {user.first_name}
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="rounded-full p-2 text-gray-600 transition-colors hover:bg-gray-100 hover:text-red-600"
                    aria-label="Log out"
                    title="Log out"
                  >
                    <LogOut size={20} />
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="rounded-full px-4 py-2 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-100"
                  >
                    Log in
                  </Link>
                  <Link
                    to="/signup"
                    className="rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700"
                  >
                    Sign up
                  </Link>
                </>
              )}
            </div>

            {/* Mobile menu toggle */}
            <button
              type="button"
              onClick={() => setIsMenuOpen((open) => !open)}
              className="rounded-full p-2 text-gray-700 transition-colors hover:bg-gray-100 md:hidden"
              aria-label={isMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={isMenuOpen}
            >
              {isMenuOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>

          {/* Mobile search */}
          <div className="pb-3 sm:hidden">
            <form onSubmit={handleSearch} role="search">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400"
                  size={19}
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search for ideas"
                  aria-label="Search"
                  className="w-full rounded-full border border-transparent bg-gray-100 py-2.5 pl-11 pr-4 text-sm text-gray-900 outline-none focus:border-gray-300 focus:bg-white focus:ring-2 focus:ring-red-500/20"
                />
              </div>
            </form>
          </div>
        </div>

        {/* Mobile dropdown menu */}
        {isMenuOpen && (
          <div className="border-t border-gray-100 bg-white shadow-lg md:hidden">
            <div className="space-y-1 px-4 py-3">
              <Link
                to="/"
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-gray-700 hover:bg-gray-50"
              >
                <Home size={20} />
                <span>Home</span>
              </Link>
              <Link
                to="/explore"
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-gray-700 hover:bg-gray-50"
              >
                <Compass size={20} />
                <span>Explore</span>
              </Link>
              {user ? (
                <>
                  <Link
                    to="/create"
                    className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-gray-700 hover:bg-gray-50"
                  >
                    <Plus size={20} />
                    <span>Create Pin</span>
                  </Link>
                  <Link
                    to={`/user/${user.id}`}
                    className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-gray-700 hover:bg-gray-50"
                  >
                    <Avatar
                      src={user.avatar_url}
                      firstName={user.first_name}
                      lastName={user.last_name}
                      username={user.username}
                      size="xs"
                    />
                    <span>Your profile</span>
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-gray-700 hover:bg-gray-50"
                  >
                    <LogOut size={20} />
                    <span>Log out</span>
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-gray-700 hover:bg-gray-50"
                  >
                    <UserIcon size={20} />
                    <span>Log in</span>
                  </Link>
                  <Link
                    to="/signup"
                    className="block rounded-full bg-red-600 px-3 py-2.5 text-center font-semibold text-white hover:bg-red-700"
                  >
                    Sign up
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Mobile bottom navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 backdrop-blur md:hidden"
        aria-label="Mobile navigation"
      >
        <div className="flex items-center justify-around px-2 py-1.5">
          <Link
            to="/"
            className={`flex flex-col items-center gap-0.5 rounded-lg px-4 py-1.5 text-[11px] font-medium ${
              isActive('/') ? 'text-black' : 'text-gray-500'
            }`}
          >
            <Home size={22} />
            Home
          </Link>
          <Link
            to="/explore"
            className={`flex flex-col items-center gap-0.5 rounded-lg px-4 py-1.5 text-[11px] font-medium ${
              isActive('/explore') ? 'text-black' : 'text-gray-500'
            }`}
          >
            <Compass size={22} />
            Explore
          </Link>
          <Link
            to={user ? '/create' : '/login'}
            className={`flex flex-col items-center gap-0.5 rounded-lg px-4 py-1.5 text-[11px] font-medium ${
              isActive('/create') ? 'text-black' : 'text-gray-500'
            }`}
          >
            <Plus size={22} />
            Create
          </Link>
          <Link
            to={user ? `/user/${user.id}` : '/login'}
            className={`flex flex-col items-center gap-0.5 rounded-lg px-4 py-1.5 text-[11px] font-medium ${
              user && location.pathname.startsWith('/user/') ? 'text-black' : 'text-gray-500'
            }`}
          >
            <UserIcon size={22} />
            {user ? 'Profile' : 'Log in'}
          </Link>
        </div>
      </nav>
    </>
  );
};

export default Navbar;
