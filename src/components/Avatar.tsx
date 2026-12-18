import React, { useState } from 'react';
import { initials } from '../lib/format';

interface AvatarProps {
  src?: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const sizeClasses: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-32 h-32 text-4xl',
};

const Avatar: React.FC<AvatarProps> = ({
  src,
  firstName,
  lastName,
  username,
  size = 'sm',
  className = '',
}) => {
  const [hasError, setHasError] = useState(false);

  if (src && !hasError) {
    return (
      <img
        src={src}
        alt={username ? `${username}'s avatar` : 'User avatar'}
        onError={() => setHasError(true)}
        className={`${sizeClasses[size]} rounded-full object-cover bg-gray-200 ${className}`}
        loading="lazy"
      />
    );
  }

  return (
    <div
      aria-label={username ? `${username}'s avatar` : 'User avatar'}
      className={`${sizeClasses[size]} rounded-full bg-gradient-to-br from-red-500 to-pink-600 text-white font-semibold flex items-center justify-center shrink-0 ${className}`}
    >
      {initials(firstName, lastName, username)}
    </div>
  );
};

export default Avatar;
