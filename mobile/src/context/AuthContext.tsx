// ============================================================
// STILL POINT Mobile Auth Context
// Supabase Auth persisted via expo-secure-store + strict Official Role Guard
// Resilient to unmigrated profiles table (PGRST205) and surfaces clear errors.
// ============================================================

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { getSupabaseClient, purgeAllAuthSecureStore } from '@/lib/supabase';
import { proximityTracker } from '@/lib/proximity-service';
import {
  canProfileAccessMobileApp,
  OFFICIAL_BLOCK_MESSAGE,
  OFFICIAL_BLOCK_TITLE,
} from '@/lib/role-guard';
import { Profile } from '@/types';

/**
 * Forces immediate logout and wipes SecureStore session material whenever the app
 * transitions into the background / exit state.
 */
export async function handleAppStateLogout(
  nextAppState: AppStateStatus,
  deps: {
    signOut: () => Promise<void>;
    purgeSecureStore: () => Promise<void>;
    onLoggedOut?: () => void;
  }
): Promise<boolean> {
  if (nextAppState !== 'background') {
    return false;
  }

  await Promise.allSettled([deps.signOut(), deps.purgeSecureStore()]);
  deps.onLoggedOut?.();
  return true;
}

export interface AuthUser {
  id: string;
  email?: string;
}

export interface OfficialBlockNotice {
  title: string;
  message: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  profile: Profile | null;
  loading: boolean;
  officialBlockNotice: OfficialBlockNotice | null;
  clearOfficialBlockNotice: () => void;
  signInWithPassword: (
    email: string,
    password: string
  ) => Promise<{ error?: string; blockedOfficial?: boolean }>;
  signUpCitizen: (
    email: string,
    password: string,
    fullName: string
  ) => Promise<{ error?: string; needsConfirmation?: boolean }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Translates raw Supabase Auth / PostgREST errors into clear user-facing UI messages.
 */
export function formatAuthError(rawMessage: string): string {
  const msg = (rawMessage || '').trim();
  const lower = msg.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password. Double-check your credentials or create a new Citizen account.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Your email address is not confirmed yet. Check your inbox for the verification link.';
  }
  if (lower.includes('user already registered') || lower.includes('already exists')) {
    return 'An account with this email already exists. Switch to "Sign In to Account" instead.';
  }
  if (lower.includes('password should be at least') || lower.includes('weak password')) {
    return 'Password must be at least 6 characters long.';
  }
  if (lower.includes('invalid email') || lower.includes('unable to validate email')) {
    return 'Please enter a valid email address (e.g. name@domain.com).';
  }
  if (lower.includes('database error saving new user')) {
    return 'Account registration triggered a Supabase profiles table error. Apply the PIAMS SQL migration and run NOTIFY pgrst, \'reload schema\' in the Supabase SQL Editor.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many authentication attempts. Please wait a minute and try again.';
  }
  if (lower.includes('network request failed') || lower.includes('fetch failed')) {
    return 'Cannot reach Supabase right now. Check your internet connection and verify EXPO_PUBLIC_SUPABASE_URL.';
  }

  return msg || 'Authentication failed. Please try again.';
}

async function loadUserProfile(
  userId: string,
  email?: string,
  metadata?: Record<string, unknown>
): Promise<Profile> {
  const metadataRole = metadata?.role;
  const fallbackName =
    (typeof metadata?.full_name === 'string' && metadata.full_name.trim()) ||
    email?.split('@')[0] ||
    'Civic Citizen';

  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (!error && data) {
      return data as Profile;
    }

    // Attempt best-effort profile creation if the table exists but row is absent
    if (error && error.code === 'PGRST116') {
      const insertRow = {
        id: userId,
        full_name: fallbackName,
        role: metadataRole === 'official' ? 'official' : 'user',
        authority_id: null,
      };
      const { data: created } = await supabase
        .from('profiles')
        .upsert(insertRow, { onConflict: 'id' })
        .select('*')
        .single();
      if (created) {
        return created as Profile;
      }
    }
  } catch {
    // Gracefully fall back to auth metadata if profiles table is not yet in schema cache
  }

  return {
    id: userId,
    full_name: fallbackName,
    role: metadataRole === 'official' ? 'official' : 'user',
    authority_id: null,
    created_at: new Date().toISOString(),
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [officialBlockNotice, setOfficialBlockNotice] =
    useState<OfficialBlockNotice | null>(null);

  const applySessionUser = useCallback(
    async (
      sessionUser: {
        id: string;
        email?: string;
        user_metadata?: Record<string, unknown>;
      } | null
    ) => {
      if (!sessionUser) {
        setUser(null);
        setProfile(null);
        setLoading(false);
        return;
      }

      const loadedProfile = await loadUserProfile(
        sessionUser.id,
        sessionUser.email,
        sessionUser.user_metadata
      );

      const decision = canProfileAccessMobileApp(
        loadedProfile,
        sessionUser.user_metadata?.role
      );
      if (!decision.allowed) {
        const supabase = getSupabaseClient();
        await supabase.auth.signOut().catch(() => {});
        setUser(null);
        setProfile(null);
        setOfficialBlockNotice({
          title: decision.title || OFFICIAL_BLOCK_TITLE,
          message: decision.message || OFFICIAL_BLOCK_MESSAGE,
        });
        setLoading(false);
        return;
      }

      setOfficialBlockNotice(null);
      setUser({ id: sessionUser.id, email: sessionUser.email });
      setProfile(loadedProfile);
      setLoading(false);
    },
    []
  );

  useEffect(() => {
    let mounted = true;
    const supabase = getSupabaseClient();

    // Always start unauthenticated on cold launch (no persistent auto-login across restarts)
    Promise.allSettled([
      supabase.auth.signOut({ scope: 'local' }),
      purgeAllAuthSecureStore(),
    ]).finally(() => {
      if (!mounted) return;
      proximityTracker.reset();
      setUser(null);
      setProfile(null);
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT' || !session?.user) {
        setUser(null);
        setProfile(null);
        setLoading(false);
        return;
      }
      applySessionUser(session.user).catch(() => {
        if (mounted) setLoading(false);
      });
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (!mounted) return;
      handleAppStateLogout(nextState, {
        signOut: async () => {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        },
        purgeSecureStore: () => purgeAllAuthSecureStore(),
        onLoggedOut: () => {
          if (!mounted) return;
          proximityTracker.reset();
          setOfficialBlockNotice(null);
          setUser(null);
          setProfile(null);
          setLoading(false);
        },
      }).catch(() => {});
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
      appStateSub.remove();
    };
  }, [applySessionUser]);

  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      setOfficialBlockNotice(null);
      const trimmedEmail = email.trim().toLowerCase();
      if (!trimmedEmail.includes('@')) {
        return { error: 'Please enter a valid email address.' };
      }

      try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error) {
          return { error: formatAuthError(error.message) };
        }

        if (data.user) {
          const loadedProfile = await loadUserProfile(
            data.user.id,
            data.user.email,
            data.user.user_metadata
          );
          const decision = canProfileAccessMobileApp(
            loadedProfile,
            data.user.user_metadata?.role
          );

          if (!decision.allowed) {
            await supabase.auth.signOut().catch(() => {});
            setUser(null);
            setProfile(null);
            setOfficialBlockNotice({
              title: decision.title || OFFICIAL_BLOCK_TITLE,
              message: decision.message || OFFICIAL_BLOCK_MESSAGE,
            });
            return { blockedOfficial: true };
          }

          setUser({ id: data.user.id, email: data.user.email });
          setProfile(loadedProfile);
        }

        return {};
      } catch (err) {
        return {
          error: formatAuthError(
            err instanceof Error ? err.message : 'Unable to sign in.'
          ),
        };
      }
    },
    []
  );

  const signUpCitizen = useCallback(
    async (email: string, password: string, fullName: string) => {
      setOfficialBlockNotice(null);
      const trimmedEmail = email.trim().toLowerCase();
      const trimmedName = fullName.trim();

      if (!trimmedName) {
        return { error: 'Please enter your full name.' };
      }
      if (!trimmedEmail.includes('@')) {
        return { error: 'Please enter a valid email address.' };
      }
      if (password.length < 6) {
        return { error: 'Password must be at least 6 characters long.' };
      }

      try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              full_name: trimmedName,
              role: 'user',
            },
          },
        });

        if (error) {
          return { error: formatAuthError(error.message) };
        }

        // Supabase returns empty identities when email already exists under certain configs
        if (
          data.user &&
          Array.isArray(data.user.identities) &&
          data.user.identities.length === 0
        ) {
          return {
            error:
              'An account with this email is already registered. Please sign in instead.',
          };
        }

        if (!data.session) {
          return { needsConfirmation: true };
        }

        if (data.user) {
          await applySessionUser(data.user);
        }
        return {};
      } catch (err) {
        return {
          error: formatAuthError(
            err instanceof Error ? err.message : 'Unable to create account.'
          ),
        };
      }
    },
    [applySessionUser]
  );

  const signOut = useCallback(async () => {
    const supabase = getSupabaseClient();
    await Promise.allSettled([
      supabase.auth.signOut({ scope: 'local' }),
      purgeAllAuthSecureStore(),
    ]);
    proximityTracker.reset();
    setOfficialBlockNotice(null);
    setUser(null);
    setProfile(null);
  }, []);

  const clearOfficialBlockNotice = useCallback(() => {
    setOfficialBlockNotice(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        officialBlockNotice,
        clearOfficialBlockNotice,
        signInWithPassword,
        signUpCitizen,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
