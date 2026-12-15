import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { createClient } from '@/lib/supabase-client';
import { Profile } from '@/types';

export interface AuthContextValue {
  user: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null;
  profile: Profile | null;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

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

  const fetchProfile = useCallback(
    async (
      userId: string,
      email?: string,
      metadata?: Record<string, unknown>
    ): Promise<Profile> => {
      const metaFullName =
        typeof metadata?.full_name === 'string' ? metadata.full_name : undefined;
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
            role: 'user',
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
          role: 'user',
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
    // Clear any legacy demo keys
    localStorage.removeItem('still_point_demo_role');
    localStorage.removeItem('piams_demo_role');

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

  const signOut = useCallback(async () => {
    localStorage.removeItem('still_point_demo_role');
    localStorage.removeItem('piams_demo_role');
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
