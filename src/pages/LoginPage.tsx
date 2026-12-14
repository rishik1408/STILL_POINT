import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { StillPointBrand } from '@/components/ui/StillPointLogo';
import { MagicRings } from '@/components/reactbits/MagicRings';
import { Card, Button, Input } from '@/components/ui/shared';
import { useAuth } from '@/lib/hooks/use-auth';
import { createClient } from '@/lib/supabase-client';
import {
  Shield,
  User,
  ArrowRight,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  Phone,
  MapPin,
  Lock,
} from 'lucide-react';
import { UserRole } from '@/types';

const BENGALURU_WARD_AREAS = [
  'BBMP East Zone (Indiranagar / MG Road / Shivajinagar)',
  'BBMP South Zone (Jayanagar / Koramangala / BTM Layout)',
  'BBMP Mahadevapura Zone (Whitefield / Bellandur / KR Puram)',
  'BBMP West Zone (Malleshwaram / Rajajinagar / Majestic)',
  'BBMP Yelahanka Zone (Yelahanka / Hebbal / Jakkur)',
  'BBMP Bommanahalli Zone (HSR Layout / Bommanahalli / Silk Board)',
  'BBMP Dasarahalli Zone (Peenya / Dasarahalli / Jalahalli)',
  'BBMP Rajarajeshwari Nagar Zone (RR Nagar / Kengeri / Mysore Rd)',
];

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, profile, isDemo, loginAsDemo, refreshProfile } = useAuth();

  const redirectParam = searchParams.get('redirect');
  const roleParam = searchParams.get('role');
  const modeParam = searchParams.get('mode');

  const [isSignUp, setIsSignUp] = useState(modeParam === 'signup');
  const [role, setRole] = useState<UserRole>(roleParam === 'official' ? 'official' : 'user');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [wardArea, setWardArea] = useState(BENGALURU_WARD_AREAS[0]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Sync URL role/mode params if they change (Official never allows Sign Up)
  useEffect(() => {
    if (roleParam === 'official') {
      setRole('official');
      setIsSignUp(false);
    } else if (modeParam === 'signup') {
      setRole('user');
      setIsSignUp(true);
    }
  }, [roleParam, modeParam]);

  // If already authenticated and there is a valid redirect, forward immediately
  useEffect(() => {
    if (!user && !isDemo) return;
    if (!redirectParam) return;
    if (redirectParam.startsWith('/official') && profile?.role !== 'official') return;
    navigate(redirectParam, { replace: true });
  }, [user, isDemo, profile?.role, redirectParam, navigate]);

  const resolveDestination = (resolvedRole: UserRole) => {
    if (redirectParam) {
      if (redirectParam.startsWith('/official') && resolvedRole !== 'official') {
        return '/user';
      }
      if (redirectParam.startsWith('/user') || redirectParam.startsWith('/official')) {
        return redirectParam;
      }
    }
    return resolvedRole === 'official' ? '/official' : '/user';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const supabase = createClient();
      if (isSignUp) {
        if (role === 'official') {
          throw new Error('Self-registration is not permitted for Municipal Official accounts.');
        }
        if (!fullName.trim()) {
          throw new Error('Please enter your full name.');
        }
        if (!phone.trim() || phone.replace(/\D/g, '').length < 8) {
          throw new Error('Please enter a valid contact phone number.');
        }

        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim(),
              role: 'user',
              phone: phone.trim(),
              ward_area: wardArea,
            },
          },
        });
        if (error) throw error;

        if (data.session) {
          await refreshProfile();
          navigate(resolveDestination('user'), { replace: true });
          return;
        }

        setSuccessMsg(
          'Account created! Please check your email to confirm your address, or sign in below if auto-confirmed.'
        );
        setIsSignUp(false);
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;

        // Determine actual account role from profiles table (never trust client tab alone)
        let resolvedRole: UserRole = 'user';
        if (data.user?.id) {
          const { data: profileRow } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', data.user.id)
            .single();
          if (profileRow?.role === 'official') {
            resolvedRole = 'official';
          }
        }

        if (role === 'official' && resolvedRole !== 'official') {
          await supabase.auth.signOut();
          throw new Error(
            'Access denied: This account is registered as a Public Citizen and cannot access the Municipal Official Console.'
          );
        }

        await refreshProfile();
        navigate(resolveDestination(resolvedRole), { replace: true });
      }
    } catch (err: any) {
      setErrorMsg(
        err.message || 'Authentication failed. Please check credentials or try Demo mode.'
      );
    } finally {
      setLoading(false);
    }
  };

  const isReportRedirect = redirectParam?.includes('/user/report');
  const isOfficialRedirect = redirectParam?.startsWith('/official');

  return (
    <div className="min-h-screen bg-[#F6F4EF] grid grid-cols-1 lg:grid-cols-12">
      {/* Left Architectural Brand Panel (Desktop) */}
      <div className="hidden lg:flex lg:col-span-5 relative overflow-hidden bg-[#1A221D] text-[#F6F4EF] p-12 flex-col justify-between border-r border-[#34423A]">
        <div className="absolute inset-0 opacity-55">
          <MagicRings
            theme="dark"
            color="#C58A66"
            colorTwo="#5E6F63"
            ringCount={6}
            motion="breathe"
            speed={0.7}
            glow={0.9}
            opacity={0.55}
            clickBurst={false}
          />
        </div>

        <div className="relative z-10">
          <Link to="/" className="inline-block group">
            <StillPointBrand
              inverted
              subtitle="Bengaluru BBMP · PIAMS"
              markSize={30}
              wordmarkClassName="text-xl"
            />
          </Link>
        </div>

        <div className="relative z-10 space-y-6 max-w-md">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#26302A]/90 border border-[#3D4B41] text-[11px] font-semibold text-[#C58A66]">
            Closed-Loop Civic Accountability
          </span>
          <h1 className="text-4xl font-heading font-extrabold leading-tight text-[#F6F4EF]">
            One unified portal for citizens &amp; ward engineers.
          </h1>
          <p className="text-sm text-[#A3AD9C] leading-relaxed">
            Every geotagged defect report flows deterministically into BBMP’s 8 municipal zones with Vision AI triage and paired repair verification.
          </p>
          <ul className="space-y-2.5 text-xs text-[#E4E0D6] pt-2">
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#C58A66]" />
              <span>Verified citizen identity for accountable defect intake</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#C58A66]" />
              <span>Non-overlapping 8-zone PostGIS ward routing</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#C58A66]" />
              <span>Strict public-infrastructure Vision AI gatekeeper</span>
            </li>
          </ul>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-[#A3AD9C] border-t border-[#34423A] pt-6">
          <span>Stone &amp; Sage Edition</span>
          <Link to="/" className="inline-flex items-center gap-1.5 text-[#F6F4EF] hover:text-[#C58A66] transition-colors">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Home
          </Link>
        </div>
      </div>

      {/* Right Auth Form Panel */}
      <div className="lg:col-span-7 flex flex-col justify-center py-10 px-4 sm:px-8 lg:px-16">
        <div className="sm:mx-auto sm:w-full sm:max-w-md">
          <div className="text-center lg:text-left mb-5">
            <Link to="/" className="inline-flex lg:hidden items-center gap-3 mb-5">
              <StillPointBrand markSize={30} wordmarkClassName="text-xl" />
            </Link>
            <h2 className="text-2xl sm:text-3xl font-heading font-extrabold text-[#26302A]">
              {isSignUp ? 'Create Civic Account' : 'Sign in to Portal'}
            </h2>
            <p className="mt-1.5 text-xs sm:text-sm text-[#5E6F63]">
              Access the Public Infrastructure Asset Monitoring System
            </p>
          </div>

          {/* Contextual Redirect Notice */}
          {(isReportRedirect || isOfficialRedirect) && (
            <div className="mb-4 p-3.5 rounded-2xl bg-[#C58A66]/15 border border-[#C58A66]/40 text-[#26302A] text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-[#C58A66] shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  {isReportRedirect
                    ? 'Sign in or Sign up required to report a defect'
                    : 'Municipal Official credentials required'}
                </p>
                <p className="text-[#5E6F63] mt-0.5">
                  {isReportRedirect
                    ? 'Please log in or create an account with your basic contact details before uploading defect photos.'
                    : 'Sign in with a Municipal Official account (or use Demo Official below) to access the Ward Command Console.'}
                </p>
              </div>
            </div>
          )}

          {/* Instant Demo Switcher Banner */}
          <div className="mb-5 p-4 rounded-2xl bg-[#EDE9E0]/90 border border-[#E4E0D6] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#C58A66]" />
                <span className="text-xs font-bold text-[#26302A]">
                  1-Click Instant Demo Access
                </span>
              </div>
              <span className="text-[10px] font-mono text-[#5E6F63]">No password needed</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => loginAsDemo('user', redirectParam)}
                className="gap-1.5 border-[#D5CFBE] bg-white text-xs hover:bg-[#FAF9F5]"
              >
                <User className="w-3.5 h-3.5 text-[#C58A66]" />
                <span>Demo Citizen</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => loginAsDemo('official', redirectParam)}
                className="gap-1.5 border-[#D5CFBE] bg-white text-xs hover:bg-[#FAF9F5]"
              >
                <Shield className="w-3.5 h-3.5 text-[#5E6F63]" />
                <span>Demo Official</span>
              </Button>
            </div>
          </div>

          {/* Auth Form Card */}
          <Card variant="white" className="p-6 sm:p-8 space-y-5 border-[#E4E0D6] shadow-sm">
            {/* Role Switcher */}
            <div className="grid grid-cols-2 gap-2 p-1 bg-[#EDE9E0] rounded-xl border border-[#E4E0D6]">
              <button
                type="button"
                onClick={() => {
                  setRole('user');
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all ${
                  role === 'user'
                    ? 'bg-white text-[#26302A] shadow-sm'
                    : 'text-[#5E6F63] hover:text-[#26302A]'
                }`}
              >
                <User className="w-3.5 h-3.5 text-[#C58A66]" />
                <span>Public Citizen</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRole('official');
                  setIsSignUp(false);
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all ${
                  role === 'official'
                    ? 'bg-[#26302A] text-white shadow-sm'
                    : 'text-[#5E6F63] hover:text-[#26302A]'
                }`}
              >
                <Shield className="w-3.5 h-3.5 text-[#C58A66]" />
                <span>Municipal Official</span>
              </button>
            </div>

            {role === 'official' && (
              <div className="p-3 rounded-xl bg-[#26302A]/5 border border-[#26302A]/15 text-[#26302A] text-xs flex items-start gap-2">
                <Lock className="w-4 h-4 text-[#5E6F63] shrink-0 mt-0.5" />
                <span>
                  Official portal sign-up is disabled. Sign in with BBMP-issued credentials (or Demo Official above).
                </span>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl bg-[#A84835]/15 border border-[#A84835]/30 text-[#A84835] text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-3 rounded-xl bg-[#15803D]/15 border border-[#15803D]/30 text-[#15803D] text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {isSignUp && role === 'user' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-[#26302A] mb-1">
                      Full Name <span className="text-[#A84835]">*</span>
                    </label>
                    <Input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Aditi Verma"
                      className="bg-[#F6F4EF]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#26302A] mb-1">
                      Phone Number <span className="text-[#A84835]">*</span>
                    </label>
                    <div className="relative">
                      <Phone className="w-3.5 h-3.5 text-[#5E6F63] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <Input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="bg-[#F6F4EF] pl-9"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#26302A] mb-1">
                      Neighborhood / BBMP Zone <span className="text-[#A84835]">*</span>
                    </label>
                    <div className="relative">
                      <MapPin className="w-3.5 h-3.5 text-[#5E6F63] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <select
                        required
                        value={wardArea}
                        onChange={(e) => setWardArea(e.target.value)}
                        className="w-full rounded-xl border border-[#D5CFBE] bg-[#F6F4EF] pl-9 pr-3 py-2 text-sm text-[#26302A] focus:outline-none focus:ring-2 focus:ring-[#C58A66]/40"
                      >
                        {BENGALURU_WARD_AREAS.map((area) => (
                          <option key={area} value={area}>
                            {area}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#26302A] mb-1">
                  Email Address <span className="text-[#A84835]">*</span>
                </label>
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="bg-[#F6F4EF]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#26302A] mb-1">
                  Password <span className="text-[#A84835]">*</span>
                </label>
                <Input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="bg-[#F6F4EF]"
                />
              </div>

              <Button
                type="submit"
                variant={role === 'official' ? 'primary' : 'clay'}
                size="lg"
                loading={loading}
                className="w-full justify-center mt-2 shadow-sm"
              >
                <span>{isSignUp ? 'Create Account & Continue' : 'Sign In'}</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </form>

            {/* Toggle between Sign In and Sign Up (Public Citizen only) */}
            {role === 'user' && (
              <div className="text-center pt-2 border-t border-[#E4E0D6]">
                <button
                  type="button"
                  onClick={() => {
                    setIsSignUp(!isSignUp);
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className="text-xs text-[#5E6F63] hover:text-[#26302A] font-semibold underline underline-offset-4"
                >
                  {isSignUp
                    ? 'Already have an account? Sign in'
                    : "Don't have an account? Sign up with basic info"}
                </button>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
