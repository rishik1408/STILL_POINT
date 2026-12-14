import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { StillPointLogo } from '@/components/ui/StillPointLogo';
import { Button } from '@/components/ui/shared';
import { Download, Menu, X, Shield, Lock, User, LogOut } from 'lucide-react';
import { useAuth } from '@/lib/hooks/use-auth';

interface NavbarProps {
  onOpenPwaModal?: () => void;
}

export function Navbar({ onOpenPwaModal }: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const { user, profile, isDemo, signOut } = useAuth();

  const navLinks = [
    { label: 'Home', href: '/user' },
    { label: 'Map', href: '/user/map' },
    { label: 'Report', href: '/user/report' },
    { label: 'Auditor', href: '/user/auditor' },
  ];

  return (
    <nav className="sticky top-0 z-50 bg-[#F6F4EF]/85 backdrop-blur-xl border-b border-[#E4E0D6]/90">
      <div className="max-w-7xl mx-auto px-6 lg:px-8 h-18 py-3 flex items-center justify-between gap-4">
        {/* Brand / Separated Eye Mark + Wordmark */}
        <Link to="/" className="flex items-center gap-3 group focus:outline-none shrink-0">
          <div className="w-10 h-10 flex items-center justify-center group-hover:opacity-80 transition-opacity">
            <StillPointLogo variant="mark" size={32} />
          </div>
          <div className="flex flex-col">
            <span className="font-brand text-xl tracking-wide text-[#26302A] leading-none">
              STILL POINT
            </span>
            <span className="text-[10px] font-medium tracking-wider uppercase text-[#5E6F63] hidden sm:block mt-0.5">
              Bengaluru Civic Intelligence
            </span>
          </div>
        </Link>

        {/* Desktop Nav Links */}
        <div className="hidden lg:flex items-center gap-1 p-1 rounded-2xl bg-[#EDE9E0]/75 border border-[#E4E0D6] shrink-0">
          {navLinks.map((link) => {
            const isActive = location.pathname === link.href;
            const isAuthenticated = Boolean(user || isDemo);
            const targetHref = isAuthenticated
              ? link.href
              : `/login?redirect=${encodeURIComponent(link.href)}`;
            return (
              <Link
                key={link.href}
                to={targetHref}
                title={isAuthenticated ? link.label : `Sign in to access ${link.label}`}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs xl:text-sm font-medium whitespace-nowrap transition-all ${
                  isActive
                    ? 'text-[#26302A] bg-white shadow-sm font-semibold'
                    : 'text-[#5E6F63] hover:text-[#26302A] hover:bg-white/50'
                }`}
              >
                {!isAuthenticated && <Lock className="w-3 h-3 text-[#989E98]" />}
                <span>{link.label}</span>
              </Link>
            );
          })}
        </div>

        {/* Right Action CTAs */}
        <div className="hidden sm:flex items-center gap-2.5 shrink-0">
          {onOpenPwaModal && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenPwaModal}
              className="gap-2 bg-white/70 border-[#D5CFBE] text-[#26302A] hover:bg-white"
            >
              <Download className="w-3.5 h-3.5 text-[#C58A66]" />
              <span>Download App</span>
            </Button>
          )}

          {user || isDemo ? (
            <div className="flex items-center gap-2 pl-2 border-l border-[#E4E0D6]">
              <Link
                to={profile?.role === 'official' ? '/official' : '/user'}
                className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#E4E0D6]/60 text-xs font-medium text-[#26302A] hover:bg-[#E4E0D6]"
              >
                {profile?.role === 'official' ? (
                  <Shield className="w-3.5 h-3.5 text-[#5E6F63]" />
                ) : (
                  <User className="w-3.5 h-3.5 text-[#C58A66]" />
                )}
                <span className="truncate max-w-[120px]">{profile?.full_name?.split(' ')[0] || 'Portal'}</span>
              </Link>
              <button
                onClick={signOut}
                title="Sign out"
                className="p-1.5 rounded-lg text-[#5E6F63] hover:text-[#26302A] hover:bg-[#E4E0D6]/40"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <Link to="/login">
              <Button variant="clay" size="sm" className="shadow-sm">
                Portal Login
              </Button>
            </Link>
          )}
        </div>

        {/* Mobile menu trigger */}
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="md:hidden p-2 rounded-xl text-[#26302A] hover:bg-[#E4E0D6]/60"
          aria-label="Toggle Navigation"
        >
          {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden px-6 pt-3 pb-6 border-b border-[#E4E0D6] bg-[#F6F4EF] space-y-2">
          {navLinks.map((link) => {
            const isAuthenticated = Boolean(user || isDemo);
            const targetHref = isAuthenticated
              ? link.href
              : `/login?redirect=${encodeURIComponent(link.href)}`;
            return (
              <Link
                key={link.href}
                to={targetHref}
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-base font-medium text-[#26302A] hover:bg-[#E4E0D6]/60"
              >
                {!isAuthenticated && <Lock className="w-3.5 h-3.5 text-[#989E98]" />}
                <span>{link.label}</span>
              </Link>
            );
          })}
          <div className="pt-4 border-t border-[#E4E0D6] flex flex-col gap-2">
            {onOpenPwaModal && (
              <Button
                variant="outline"
                size="md"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenPwaModal();
                }}
                className="w-full justify-center"
              >
                <Download className="w-4 h-4 text-[#C58A66]" />
                Download Mobile App (PWA)
              </Button>
            )}
            {user || isDemo ? (
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setMobileMenuOpen(false);
                  signOut();
                }}
                className="w-full justify-center"
              >
                Sign Out ({profile?.full_name?.split(' ')[0]})
              </Button>
            ) : (
              <Link to="/login" onClick={() => setMobileMenuOpen(false)}>
                <Button variant="clay" size="md" className="w-full justify-center">
                  Portal Login
                </Button>
              </Link>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
