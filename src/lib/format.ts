const relativeFormatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export const formatCount = (count = 0): string => {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(count % 1_000_000 === 0 ? 0 : 1)}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(count % 1_000 === 0 ? 0 : 1)}K`;
  }
  return String(count);
};

export const formatDate = (value?: string): string => {
  if (!value) return '';
  return new Date(value).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
};

export const formatRelativeTime = (value?: string): string => {
  if (!value) return '';
  const date = new Date(value).getTime();
  const now = Date.now();
  const diffSeconds = Math.round((date - now) / 1000);

  const divisions: Array<[number, Intl.RelativeTimeFormatUnit]> = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [7, 'day'],
    [4.34524, 'week'],
    [12, 'month'],
    [Number.POSITIVE_INFINITY, 'year'],
  ];

  let duration = diffSeconds;
  for (const [amount, unit] of divisions) {
    if (Math.abs(duration) < amount) {
      return relativeFormatter.format(Math.round(duration), unit);
    }
    duration /= amount;
  }

  return formatDate(value);
};

export const initials = (firstName?: string, lastName?: string, username?: string): string => {
  const fromName = `${firstName?.[0] || ''}${lastName?.[0] || ''}`.trim();
  if (fromName) return fromName.toUpperCase();
  return (username?.[0] || '?').toUpperCase();
};
