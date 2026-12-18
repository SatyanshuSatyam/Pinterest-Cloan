export interface Category {
  value: string;
  label: string;
  emoji: string;
  gradient: string;
}

export const CATEGORIES: Category[] = [
  { value: 'general', label: 'General', emoji: '📌', gradient: 'from-slate-500 to-slate-700' },
  { value: 'art', label: 'Art', emoji: '🎨', gradient: 'from-fuchsia-500 to-purple-700' },
  { value: 'food', label: 'Food', emoji: '🍜', gradient: 'from-orange-400 to-red-600' },
  { value: 'travel', label: 'Travel', emoji: '✈️', gradient: 'from-sky-400 to-blue-700' },
  { value: 'fashion', label: 'Fashion', emoji: '👗', gradient: 'from-pink-400 to-rose-600' },
  { value: 'home', label: 'Home', emoji: '🏡', gradient: 'from-amber-400 to-orange-600' },
  { value: 'nature', label: 'Nature', emoji: '🌿', gradient: 'from-emerald-400 to-green-700' },
  { value: 'photography', label: 'Photography', emoji: '📷', gradient: 'from-gray-500 to-gray-800' },
  { value: 'design', label: 'Design', emoji: '🖌️', gradient: 'from-cyan-400 to-teal-600' },
  { value: 'technology', label: 'Technology', emoji: '💻', gradient: 'from-indigo-400 to-violet-700' },
];

export const getCategory = (value?: string): Category => {
  return CATEGORIES.find((category) => category.value === value) || CATEGORIES[0];
};

export const CATEGORY_VALUES = CATEGORIES.map((category) => category.value);
