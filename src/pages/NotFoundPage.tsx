import React from 'react';
import { Link } from 'react-router-dom';
import { Compass, Home } from 'lucide-react';

const NotFoundPage: React.FC = () => {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">
      <p className="text-7xl font-black text-red-600">404</p>
      <h1 className="mt-3 text-2xl font-bold text-gray-900">This page went off the board</h1>
      <p className="mt-2 max-w-md text-gray-600">
        The page you're looking for doesn't exist or may have been moved.
      </p>
      <div className="mt-6 flex items-center gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700"
        >
          <Home size={17} />
          Go home
        </Link>
        <Link
          to="/explore"
          className="inline-flex items-center gap-2 rounded-full bg-gray-100 px-5 py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-200"
        >
          <Compass size={17} />
          Explore
        </Link>
      </div>
    </div>
  );
};

export default NotFoundPage;
