import { useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, Link } from 'react-router-dom';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { PWAInstallModal } from '@/components/landing/PWAInstallModal';
import { StillPointChatbot } from '@/components/ui/StillPointChatbot';
import { usePWAInstall } from '@/lib/hooks/use-pwa-install';
import { AuthProvider, useAuth } from '@/lib/hooks/use-auth';
import { Spinner, Card, Button } from '@/components/ui/shared';
import { Shield, ArrowLeft, LogIn } from 'lucide-react';

// Pages
import { LandingPage } from '@/pages/LandingPage';
import { LoginPage } from '@/pages/LoginPage';

// Citizen Portal Pages
import { UserLayout } from '@/pages/user/UserLayout';
import { UserDashboardPage } from '@/pages/user/UserDashboardPage';
import { UserMapPage } from '@/pages/user/UserMapPage';
import { ReportIssuePage } from '@/pages/user/ReportIssuePage';
import { AssetRegistryPage } from '@/pages/user/AssetRegistryPage';
import { AIAuditorPage } from '@/pages/user/AIAuditorPage';

// Official Console Pages
import { OfficialLayout } from '@/pages/official/OfficialLayout';
import { OfficialDashboardPage } from '@/pages/official/OfficialDashboardPage';
import { OfficialMapPage } from '@/pages/official/OfficialMapPage';
import { UpdateProgressPage } from '@/pages/official/UpdateProgressPage';

function RequireAuth({ children }: { children: JSX.Element }) {
  const { user, isDemo, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Spinner />
      </div>
    );
  }

  if (!user && !isDemo) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirect}`} replace />;
  }

  return children;
}

function RequireOfficial({ children }: { children: JSX.Element }) {
  const { user, profile, isDemo, loading, signOut } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F4EF] flex items-center justify-center">
        <Spinner />
      </div>
    );
  }

  if (!user && !isDemo) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?role=official&redirect=${redirect}`} replace />;
  }

  if (!profile || profile.role !== 'official') {
    return (
      <div className="min-h-screen bg-[#F6F4EF] flex items-center justify-center p-6">
        <Card variant="white" className="max-w-md w-full p-8 text-center space-y-5 border-[#E4E0D6]">
          <div className="w-12 h-12 rounded-2xl bg-[#A84835]/10 text-[#A84835] flex items-center justify-center mx-auto">
            <Shield className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-heading font-bold text-[#26302A]">
              Municipal Official Access Required
            </h2>
            <p className="text-xs sm:text-sm text-[#5E6F63]">
              You are currently signed in as a Public Citizen ({profile?.full_name || 'Citizen'}). Citizens cannot access the Municipal Official Console.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <Link to="/user/map" className="flex-1">
              <Button variant="outline" size="md" className="w-full justify-center gap-1.5">
                <ArrowLeft className="w-4 h-4" />
                <span>Citizen Portal</span>
              </Button>
            </Link>
            <Button
              variant="clay"
              size="md"
              onClick={signOut}
              className="flex-1 justify-center gap-1.5"
            >
              <LogIn className="w-4 h-4" />
              <span>Official Sign In</span>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return children;
}

export function App() {
  const [isPwaModalOpen, setIsPwaModalOpen] = useState(false);
  const routerBase = import.meta.env.BASE_URL.replace(/\/$/, '') || undefined;
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    promptInstall,
    downloadOfflinePackage,
  } = usePWAInstall();

  return (
    <BrowserRouter basename={routerBase}>
      <AuthProvider>
        <Routes>
          {/* Public Landing Page */}
          <Route
            path="/"
            element={
              <div className="min-h-screen flex flex-col bg-[#F6F4EF] text-[#26302A]">
                <Navbar onOpenPwaModal={() => setIsPwaModalOpen(true)} />
                <main className="flex-1">
                  <LandingPage onOpenPwaModal={() => setIsPwaModalOpen(true)} />
                </main>
                <Footer />
              </div>
            }
          />

          {/* Portal Login */}
          <Route path="/login" element={<LoginPage />} />

          {/* Citizen Portal Routes (Protected by Auth Guard) */}
          <Route
            path="/user"
            element={
              <RequireAuth>
                <UserLayout />
              </RequireAuth>
            }
          >
            <Route index element={<UserDashboardPage />} />
            <Route path="map" element={<UserMapPage />} />
            <Route path="report" element={<ReportIssuePage />} />
            <Route path="registry" element={<AssetRegistryPage />} />
            <Route path="auditor" element={<AIAuditorPage />} />
          </Route>

          {/* Municipal Official Routes (Protected by Official Role Guard) */}
          <Route
            path="/official"
            element={
              <RequireOfficial>
                <OfficialLayout />
              </RequireOfficial>
            }
          >
            <Route index element={<OfficialDashboardPage />} />
            <Route path="map" element={<OfficialMapPage />} />
            <Route path="update/:issueId" element={<UpdateProgressPage />} />
          </Route>

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>

        {/* PWA Install Modal */}
        <PWAInstallModal
          isOpen={isPwaModalOpen}
          onClose={() => setIsPwaModalOpen(false)}
          isInstallable={isInstallable}
          isInstalled={isInstalled}
          isIOS={isIOS}
          isAndroid={isAndroid}
          onInstall={promptInstall}
          onDownloadPackage={downloadOfflinePackage}
        />

        {/* STILL POINT Knowledge-Restricted Assistant */}
        <StillPointChatbot />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
