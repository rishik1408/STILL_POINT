import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { StillPointLogo } from '@/components/ui/StillPointLogo';
import { MagicRings } from '@/components/reactbits/MagicRings';
import { Card, Button, Input } from '@/components/ui/shared';
import { useAuth } from '@/lib/hooks/use-auth';
import { createClient } from '@/lib/supabase-client';
import { Shield, User, ArrowRight, Sparkles, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react';
import { UserRole } from '@/types';

export function LoginPage() {
  const navigate = useNavigate();
  const { loginAsDemo } = useAuth();

  const [isSignUp, setIsSignUp] = useState(false);
  const [role, setRole] = useState<UserRole>('user');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);

    try {
      const supabase = createClient();
      if (isSignUp) {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              full_name: fullName,
              role: role,
            },
          },
        });
        if (error) throw error;
        alert('Account created! Please check your email or proceed with login.');
        setIsSignUp(false);
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;

        // Route by role
        if (role === 'official') {
          navigate('/official');
        } else {
          navigate('/user');
        }
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Authentication failed. Please check credentials or try Demo mode.');
    } finally {
      setLoading(false);
    }
  };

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
          <Link to="/" className="inline-flex items-center gap-3 group">
            <div className="w-11 h-11 rounded-2xl bg-[#26302A] border border-[#3D4B41] flex items-center justify-center shadow-sm">
              <StillPointLogo variant="mark" inverted size={30} />
            </div>
            <div>
              <span className="font-heading font-extrabold text-lg tracking-tight text-[#F6F4EF] block">
                STILL POINT
              </span>
              <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#A3AD9C]">
                Bengaluru BBMP · PIAMS
              </span>
            </div>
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
              <span>Real-time Supabase sync across web &amp; mobile</span>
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
      <div className="lg:col-span-7 flex flex-col justify-center py-12 px-4 sm:px-8 lg:px-16">
        <div className="sm:mx-auto sm:w-full sm:max-w-md">
          <div className="text-center lg:text-left mb-6">
            <Link to="/" className="inline-flex lg:hidden items-center gap-3 mb-5">
              <div className="w-11 h-11 rounded-2xl bg-white border border-[#E4E0D6] flex items-center justify-center shadow-sm">
                <StillPointLogo variant="mark" size={30} />
              </div>
              <span className="font-heading font-extrabold text-xl tracking-tight text-[#26302A]">
                STILL POINT
              </span>
            </Link>
            <h2 className="text-2xl sm:text-3xl font-heading font-extrabold text-[#26302A]">
              {isSignUp ? 'Create Civic Account' : 'Sign in to Portal'}
            </h2>
            <p className="mt-1.5 text-xs sm:text-sm text-[#5E6F63]">
              Access the Public Infrastructure Asset Monitoring System
            </p>
          </div>

          {/* Instant Demo Switcher Banner */}
          <div className="mb-6 p-4 rounded-2xl bg-[#EDE9E0]/90 border border-[#E4E0D6] space-y-3">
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
                onClick={() => loginAsDemo('user')}
                className="gap-1.5 border-[#D5CFBE] bg-white text-xs hover:bg-[#FAF9F5]"
              >
                <User className="w-3.5 h-3.5 text-[#C58A66]" />
                <span>Demo Citizen</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => loginAsDemo('official')}
                className="gap-1.5 border-[#D5CFBE] bg-white text-xs hover:bg-[#FAF9F5]"
              >
                <Shield className="w-3.5 h-3.5 text-[#5E6F63]" />
                <span>Demo Official</span>
              </Button>
            </div>
          </div>

          {/* Auth Form Card */}
          <Card variant="white" className="p-6 sm:p-8 space-y-6 border-[#E4E0D6] shadow-sm">
          {/* Role Switcher */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-[#EDE9E0] rounded-xl border border-[#E4E0D6]">
            <button
              type="button"
              onClick={() => setRole('user')}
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
              onClick={() => setRole('official')}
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

          {errorMsg && (
            <div className="p-3 rounded-xl bg-[#A84835]/15 border border-[#A84835]/30 text-[#A84835] text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {isSignUp && (
              <div>
                <label className="block text-xs font-semibold text-[#26302A] mb-1">
                  Full Name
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
            )}

            <div>
              <label className="block text-xs font-semibold text-[#26302A] mb-1">
                Email Address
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
                Password
              </label>
              <Input
                type="password"
                required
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
              <span>{isSignUp ? 'Create Account' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </form>

          {/* Toggle between Sign In and Sign Up */}
          <div className="text-center pt-2 border-t border-[#E4E0D6]">
            <button
              type="button"
              onClick={() => setIsSignUp(!isSignUp)}
              className="text-xs text-[#5E6F63] hover:text-[#26302A] font-semibold underline underline-offset-4"
            >
              {isSignUp
                ? 'Already have an account? Sign in'
                : "Don't have an account? Create one"}
            </button>
          </div>
        </Card>
        </div>
      </div>
    </div>
  );
}
