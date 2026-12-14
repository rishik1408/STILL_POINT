import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { createClient } from '@/lib/supabase-client';
import { Profile, UserRole } from '@/types';

export interface AuthContextValue {
  user: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null;
  profile: Profile | null;
  loading: boolean;
  isDemo: boolean;
  loginAsDemo: (role: UserRole, redirectTo?: string | null) => void;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const DEMO_CITIZEN_PROFILE: Profile = {
  id: 'p1000000-0000-0000-0000-000000000001',
  full_name: 'Aditi Verma (Citizen Reporter)',
  role: 'user',
  authority_id: null,
  phone: '+91 98450 11223',
  ward_area: 'Indiranagar · BBMP East Zone',
  created_at: new Date().toISOString(),
};

const DEMO_OFFICIAL_PROFILE: Profile = {
  id: 'p2000000-0000-0000-0000-000000000002',
  full_name: 'Er. K. Ramesh (BBMP East Executive Engineer)',
  role: 'official',
  authority_id: 'a1000000-0000-0000-0000-000000000001',
  phone: '+91 80 2297 5801',
  ward_area: 'BBMP East Zone',
  department: 'Road Infrastructure Division',
  created_at: new Date().toISOString(),
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [user, setUser] = useState<{
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown>;
  } | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isDemo, setIsDemo] = useState(false);

  const fetchProfile = useCallback(
    async (
      userId: string,
      email?: string,
      metadata?: Record<string, unknown>
    ): Promise<Profile> => {
      const metaFullName =
        typeof metadata?.full_name === 'string' ? metadata.full_name : undefined;
      const metaRole: UserRole =
        metadata?.role === 'official' ? 'official' : 'user';
      const metaPhone =
        typeof metadata?.phone === 'string' ? metadata.phone : null;
      const metaWardArea =
        typeof metadata?.ward_area === 'string' ? metadata.ward_area : null;
      const metaDepartment =
        typeof metadata?.department === 'string' ? metadata.department : null;

      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .single();

        if (error || !data) {
          const fallbackProfile: Profile = {
            id: userId,
            full_name: metaFullName || email?.split('@')[0] || 'Civic User',
            role: metaRole,
            authority_id: null,
            phone: metaPhone,
            ward_area: metaWardArea,
            department: metaDepartment,
            created_at: new Date().toISOString(),
          };
          setProfile(fallbackProfile);
          return fallbackProfile;
        }

        const mergedProfile: Profile = {
          ...(data as Profile),
          phone: (data as Profile).phone ?? metaPhone,
          ward_area: (data as Profile).ward_area ?? metaWardArea,
          department: (data as Profile).department ?? metaDepartment,
        };
        setProfile(mergedProfile);
        return mergedProfile;
      } catch {
        const fallbackProfile: Profile = {
          id: userId,
          full_name: metaFullName || email?.split('@')[0] || 'Civic User',
          role: metaRole,
          authority_id: null,
          phone: metaPhone,
          ward_area: metaWardArea,
          department: metaDepartment,
          created_at: new Date().toISOString(),
        };
        setProfile(fallbackProfile);
        return fallbackProfile;
      }
    },
    []
  );

  const refreshProfile = useCallback(async () => {
    try {
      const supabase = createClient();
      const { data } = await supabase.auth.getUser();
      if (data.user) {
        setUser({
          id: data.user.id,
          email: data.user.email,
          user_metadata: data.user.user_metadata,
        });
        await fetchProfile(data.user.id, data.user.email, data.user.user_metadata);
      }
    } catch {
      // ignore
    }
  }, [fetchProfile]);

  useEffect(() => {
    const demoRole =
      localStorage.getItem('still_point_demo_role') ||
      localStorage.getItem('piams_demo_role');

    if (demoRole === 'official') {
      setUser({ id: DEMO_OFFICIAL_PROFILE.id, email: 'ward.a.engineer@stillpoint.gov' });
      setProfile(DEMO_OFFICIAL_PROFILE);
      setIsDemo(true);
      setLoading(false);
      return;
    } else if (demoRole === 'user') {
      setUser({ id: DEMO_CITIZEN_PROFILE.id, email: 'aditi.verma@citizen.org' });
      setProfile(DEMO_CITIZEN_PROFILE);
      setIsDemo(true);
      setLoading(false);
      return;
    }

    let isMounted = true;
    try {
      const supabase = createClient();
      supabase.auth
        .getUser()
        .then(async ({ data }) => {
          if (!isMounted) return;
          if (data.user) {
            setUser({
              id: data.user.id,
              email: data.user.email,
              user_metadata: data.user.user_metadata,
            });
            await fetchProfile(data.user.id, data.user.email, data.user.user_metadata);
          } else {
            setUser(null);
            setProfile(null);
          }
          if (isMounted) setLoading(false);
        })
        .catch(() => {
          if (isMounted) setLoading(false);
        });

      const { data: authListener } = supabase.auth.onAuthStateChange(
        async (_event, session) => {
          if (!isMounted) return;
          const activeDemo = localStorage.getItem('still_point_demo_role');
          if (activeDemo) return;

          if (session?.user) {
            setUser({
              id: session.user.id,
              email: session.user.email,
              user_metadata: session.user.user_metadata,
            });
            await fetchProfile(
              session.user.id,
              session.user.email,
              session.user.user_metadata
            );
          } else {
            setUser(null);
            setProfile(null);
          }
          if (isMounted) setLoading(false);
        }
      );

      return () => {
        isMounted = false;
        authListener.subscription.unsubscribe();
      };
    } catch {
      setLoading(false);
    }
  }, [fetchProfile]);

  const loginAsDemo = useCallback(
    (role: UserRole, redirectTo?: string | null) => {
      localStorage.setItem('still_point_demo_role', role);
      setIsDemo(true);
      if (role === 'official') {
        setUser({ id: DEMO_OFFICIAL_PROFILE.id, email: 'ward.a.engineer@stillpoint.gov' });
        setProfile(DEMO_OFFICIAL_PROFILE);
        navigate(redirectTo && redirectTo.startsWith('/official') ? redirectTo : '/official');
      } else {
        setUser({ id: DEMO_CITIZEN_PROFILE.id, email: 'aditi.verma@citizen.org' });
        setProfile(DEMO_CITIZEN_PROFILE);
        navigate(redirectTo && redirectTo.startsWith('/user') ? redirectTo : '/user');
      }
    },
    [navigate]
  );

  const signOut = useCallback(async () => {
    localStorage.removeItem('still_point_demo_role');
    localStorage.removeItem('piams_demo_role');
    setIsDemo(false);
    setUser(null);
    setProfile(null);

    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch (err) {
      console.error('Sign out error:', err);
    }

    navigate('/login');
  }, [navigate]);

  return React.createElement(
    AuthContext.Provider,
    {
      value: {
        user,
        profile,
        loading,
        isDemo,
        loginAsDemo,
        signOut,
        refreshProfile,
      },
    },
    children
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
