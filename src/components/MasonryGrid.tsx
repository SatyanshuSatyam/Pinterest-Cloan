import React from 'react';
import Masonry from 'react-masonry-css';
import PinCard from './PinCard';
import type { Pin } from '../types';

interface MasonryGridProps {
  pins: Pin[];
  onPinUpdate?: (pinId: string, updates: Partial<Pin>) => void;
  emptyTitle?: string;
  emptySubtitle?: string;
}

const breakpointColumnsObj = {
  default: 5,
  1536: 5,
  1280: 4,
  1024: 3,
  768: 2,
  480: 2,
};

const MasonryGrid: React.FC<MasonryGridProps> = ({
  pins,
  onPinUpdate,
  emptyTitle = 'No Pins found',
  emptySubtitle = 'Try adjusting your search or create a new Pin',
}) => {
  if (pins.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-gray-500">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100">
          <span className="text-2xl">📌</span>
        </div>
        <h3 className="mb-2 text-lg font-medium text-gray-900">{emptyTitle}</h3>
        <p className="text-sm">{emptySubtitle}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1600px] px-3 py-6 sm:px-5 lg:px-8">
      <Masonry
        breakpointCols={breakpointColumnsObj}
        className="flex w-auto -ml-3"
        columnClassName="pl-3 bg-clip-padding"
      >
        {pins.map((pin) => (
          <PinCard key={pin.id} pin={pin} onPinUpdate={onPinUpdate} />
        ))}
      </Masonry>
    </div>
  );
};

export default MasonryGrid;
