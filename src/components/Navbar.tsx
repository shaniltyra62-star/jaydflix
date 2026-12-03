import { Bookmark, Compass, Download, Home, Upload, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { AppView } from '../types';

interface NavbarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenAuth: () => void;
}

export function Navbar({ activeView, onNavigate, onOpenAuth }: NavbarProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const desktopLinks: Array<{ id: AppView; label: string }> = [
    { id: 'home', label: 'Home' },
    { id: 'movies', label: 'Movies' },
    { id: 'categories', label: 'Categories' },
    { id: 'mylist', label: 'My List' },
    ...(isAdmin ? [{ id: 'admin' as AppView, label: 'Studio' }] : []),
  ];

  const mobileTabs: Array<{ id: AppView; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'movies', label: 'Explore', icon: Compass },
    { id: 'downloads', label: 'Downloads', icon: Download },
    ...(isAdmin ? [{ id: 'admin' as AppView, label: 'Studio', icon: Upload }] : []),
    { id: 'profile', label: 'Profile', icon: UserIcon },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-white/8 bg-[#08090D]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left focus-visible:outline-2 focus-visible:outline-[#38BDF8] rounded-md"
          >
            <svg
              aria-hidden="true"
              className="h-6 w-6 shrink-0"
              viewBox="0 0 28 28"
              fill="none"
            >
              <rect
                x="2"
                y="2"
                width="24"
                height="24"
                rx="6"
                className="fill-[#151822] stroke-white/15"
                strokeWidth="1.5"
              />
              <path
                d="M11 9.5L19.5 14L11 18.5V9.5Z"
                className="fill-[#7C3AED]"
              />
              <path
                d="M19.5 14L11 9.5"
                className="stroke-[#38BDF8]"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            <span className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              JaydFlix
            </span>
          </button>

          {/* Zone 2: Desktop Navigation Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7"
          >
            {desktopLinks.map((item) => {
              const isActive =
                activeView === item.id ||
                (item.id === 'movies' && activeView === 'movie-detail');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#38BDF8] rounded ${
                    isActive
                      ? 'text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#38BDF8]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => onNavigate('profile')}
                className="flex min-h-[40px] items-center gap-2.5 rounded-lg border border-white/10 bg-[#151822] px-3 py-1.5 text-sm font-medium text-slate-100 transition-colors hover:border-[#38BDF8]/50 hover:bg-[#1B1F2C] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#38BDF8]"
              >
                <img
                  src={
                    user.avatarUrl ||
                    '/src/assets/images/avatar_default_viewer_1796233967689.jpg'
                  }
                  alt={user.displayName}
                  referrerPolicy="no-referrer"
                  className="h-6 w-6 rounded-full object-cover"
                />
                <span className="max-w-[120px] truncate">{user.displayName}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="min-h-[40px] rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#6D28D9] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#38BDF8]"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar (< 15% viewport height, 44px+ hitboxes) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-white/10 bg-[#08090D]/95 backdrop-blur-md md:hidden"
      >
        <div className={`grid h-16 ${isAdmin ? 'grid-cols-5' : 'grid-cols-4'}`}>
          {mobileTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive =
              activeView === tab.id ||
              (tab.id === 'movies' &&
                (activeView === 'categories' || activeView === 'movie-detail')) ||
              (tab.id === 'profile' && activeView === 'mylist');
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onNavigate(tab.id)}
                className={`flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-1 transition-colors ${
                  isActive ? 'text-[#38BDF8]' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[11px] font-medium whitespace-nowrap">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Hidden quick helper icon reference check */}
      <span className="sr-only">
        <Bookmark className="h-4 w-4" />
      </span>
    </>
  );
}
