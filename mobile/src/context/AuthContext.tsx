// ============================================================
// STILL POINT Mobile Auth Context
// Supabase Auth persisted via expo-secure-store + strict Official Role Guard
// Resilient to unmigrated profiles table (PGRST205) and surfaces clear errors.
// ============================================================

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import {
  clearLastActiveAt,
  getSupabaseClient,
  loadLastActiveAt,
  purgeAllAuthSecureStore,
  saveLastActiveAt,
} from '@/lib/supabase';
import { proximityTracker } from '@/lib/proximity-service';
import {
  canProfileAccessMobileApp,
  OFFICIAL_BLOCK_MESSAGE,
  OFFICIAL_BLOCK_TITLE,
} from '@/lib/role-guard';
import { Profile } from '@/types';

export const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000; // 300,000 ms (5 minutes)
export const SESSION_EXPIRED_NOTICE =
  'Session expired after 5 minutes of inactivity';
const FOREGROUND_PERSIST_THROTTLE_MS = 15 * 1000;

export interface InactivityControllerDeps {
  timeoutMs?: number;
  now?: () => number;
  persistLastActiveAt: (timestampMs: number) => Promise<void>;
  readLastActiveAt: () => Promise<number | null>;
  clearLastActiveAt: () => Promise<void>;
  signOut: () => Promise<void>;
  purgeSecureStore: () => Promise<void>;
  onSessionExpired?: (notice: string) => void;
}

/**
 * Manages the 5-minute foreground and background inactivity auto-logout timer.
 * - Foreground touches reset the countdown without blocking gestures.
 * - Background/inactive transitions persist `lastActiveAt` without signing out.
 * - Returning to `active` (or cold-starting with a persisted session) logs out
 *   only when elapsed inactivity is >= 5 minutes.
 */
export class InactivitySessionController {
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private readonly deps: InactivityControllerDeps;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private active = false;
  private lastActiveAt: number | null = null;
  private lastPersistedAt = 0;
  private expiring = false;

  constructor(deps: InactivityControllerDeps) {
    this.deps = deps;
    this.timeoutMs = deps.timeoutMs ?? INACTIVITY_TIMEOUT_MS;
    this.now = deps.now ?? (() => Date.now());
  }

  isActive(): boolean {
    return this.active;
  }

  getLastActiveAt(): number | null {
    return this.lastActiveAt;
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleTimer(delayMs: number): void {
    this.clearTimer();
    const clampedDelay = Math.max(0, Math.floor(delayMs));
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.expireSession();
    }, clampedDelay);
  }

  start(initialLastActiveAt?: number): void {
    const current = this.now();
    this.active = true;
    this.expiring = false;
    this.lastActiveAt = initialLastActiveAt ?? current;
    this.lastPersistedAt = current;
    void this.deps.persistLastActiveAt(this.lastActiveAt).catch(() => {});
    const remaining = Math.max(0, this.timeoutMs - (current - this.lastActiveAt));
    this.scheduleTimer(remaining);
  }

  stop(): void {
    this.active = false;
    this.expiring = false;
    this.lastActiveAt = null;
    this.lastPersistedAt = 0;
    this.clearTimer();
  }

  recordActivity(): void {
    if (!this.active || this.expiring) return;
    const current = this.now();
    this.lastActiveAt = current;
    this.scheduleTimer(this.timeoutMs);

    if (current - this.lastPersistedAt >= FOREGROUND_PERSIST_THROTTLE_MS) {
      this.lastPersistedAt = current;
      void this.deps.persistLastActiveAt(current).catch(() => {});
    }
  }

  async handleAppStateChange(nextAppState: AppStateStatus): Promise<boolean> {
    if (!this.active || this.expiring) {
      return false;
    }

    if (nextAppState === 'background' || nextAppState === 'inactive') {
      const stamp = this.lastActiveAt ?? this.now();
      this.lastActiveAt = stamp;
      this.lastPersistedAt = stamp;
      this.clearTimer();
      await this.deps.persistLastActiveAt(stamp).catch(() => {});
      return false;
    }

    if (nextAppState === 'active') {
      const current = this.now();
      const stored = await this.deps.readLastActiveAt().catch(() => null);
      const reference = this.lastActiveAt ?? stored;

      if (reference !== null) {
        const elapsed = current - reference;
        if (elapsed >= this.timeoutMs) {
          await this.expireSession();
          return true;
        }
        this.scheduleTimer(this.timeoutMs - elapsed);
      } else {
        this.lastActiveAt = current;
        this.scheduleTimer(this.timeoutMs);
      }
      return false;
    }

    return false;
  }

  async checkColdStartExpiration(): Promise<boolean> {
    const stored = await this.deps.readLastActiveAt().catch(() => null);
    if (stored === null) {
      return false;
    }
    const elapsed = this.now() - stored;
    if (elapsed >= this.timeoutMs) {
      await this.expireSession();
      return true;
    }
    return false;
  }

  async expireSession(): Promise<void> {
    if (this.expiring) return;
    this.expiring = true;
    this.active = false;
    this.clearTimer();
    this.lastActiveAt = null;
    this.lastPersistedAt = 0;

    await Promise.allSettled([
      this.deps.signOut(),
      this.deps.purgeSecureStore(),
      this.deps.clearLastActiveAt(),
    ]);
    this.deps.onSessionExpired?.(SESSION_EXPIRED_NOTICE);
    this.expiring = false;
  }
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
  sessionExpiredNotice: string | null;
  clearSessionExpiredNotice: () => void;
  recordUserActivity: () => void;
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

  const fallbackProfile: Profile = {
    id: userId,
    full_name: fallbackName,
    role: metadataRole === 'official' ? 'official' : 'user',
    authority_id: null,
    created_at: new Date().toISOString(),
  };

  try {
    const supabase = getSupabaseClient();
    const fetchProfileTask = async (): Promise<Profile | null> => {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();

      if (!error && data) {
        return data as Profile;
      }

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
      return null;
    };

    const resolved = await Promise.race<Profile | null>([
      fetchProfileTask(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);

    if (resolved) {
      return resolved;
    }
  } catch {
    // Gracefully fall back to auth metadata if profiles table is not yet in schema cache
  }

  return fallbackProfile;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [officialBlockNotice, setOfficialBlockNotice] =
    useState<OfficialBlockNotice | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(
    null
  );
  const inactivityControllerRef = useRef<InactivitySessionController | null>(null);

  const applySessionUser = useCallback(
    async (
      sessionUser: {
        id: string;
        email?: string;
        user_metadata?: Record<string, unknown>;
      } | null
    ): Promise<boolean> => {
      if (!sessionUser) {
        setUser(null);
        setProfile(null);
        setLoading(false);
        return false;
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
        await Promise.allSettled([
          supabase.auth.signOut({ scope: 'local' }),
          purgeAllAuthSecureStore(),
        ]);
        setUser(null);
        setProfile(null);
        setOfficialBlockNotice({
          title: decision.title || OFFICIAL_BLOCK_TITLE,
          message: decision.message || OFFICIAL_BLOCK_MESSAGE,
        });
        setLoading(false);
        return false;
      }

      setOfficialBlockNotice(null);
      setUser({ id: sessionUser.id, email: sessionUser.email });
      setProfile(loadedProfile);
      setLoading(false);
      return true;
    },
    []
  );

  useEffect(() => {
    let mounted = true;
    const supabase = getSupabaseClient();

    const controller = new InactivitySessionController({
      timeoutMs: INACTIVITY_TIMEOUT_MS,
      persistLastActiveAt: (ts) => saveLastActiveAt(ts),
      readLastActiveAt: () => loadLastActiveAt(),
      clearLastActiveAt: () => clearLastActiveAt(),
      signOut: async () => {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      },
      purgeSecureStore: () => purgeAllAuthSecureStore(),
      onSessionExpired: (notice) => {
        if (!mounted) return;
        proximityTracker.reset();
        setOfficialBlockNotice(null);
        setSessionExpiredNotice(notice);
        setUser(null);
        setProfile(null);
        setLoading(false);
      },
    });
    inactivityControllerRef.current = controller;

    // On cold start, restore an existing session only if inactivity < 5 minutes
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!mounted) return;
        const sessionUser = data.session?.user ?? null;

        if (!sessionUser) {
          controller.stop();
          setUser(null);
          setProfile(null);
          setLoading(false);
          return;
        }

        const storedLastActiveAt = await loadLastActiveAt();
        if (!mounted) return;
        if (
          storedLastActiveAt !== null &&
          Date.now() - storedLastActiveAt >= INACTIVITY_TIMEOUT_MS
        ) {
          await controller.expireSession();
          return;
        }

        const accepted = await applySessionUser(sessionUser);
        if (!mounted) return;
        if (accepted) {
          controller.start(storedLastActiveAt ?? Date.now());
        }
      } catch {
        if (mounted) {
          controller.stop();
          setUser(null);
          setProfile(null);
          setLoading(false);
        }
      }
    })();

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT' || !session?.user) {
        controller.stop();
        setUser(null);
        setProfile(null);
        setLoading(false);
        return;
      }
      applySessionUser(session.user)
        .then((accepted) => {
          if (!mounted) return;
          if (accepted && !controller.isActive()) {
            controller.start(Date.now());
          }
        })
        .catch(() => {
          if (mounted) setLoading(false);
        });
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (!mounted) return;
      controller.handleAppStateChange(nextState).catch(() => {});
    });

    return () => {
      mounted = false;
      controller.stop();
      inactivityControllerRef.current = null;
      listener.subscription.unsubscribe();
      appStateSub.remove();
    };
  }, [applySessionUser]);

  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      setOfficialBlockNotice(null);
      setSessionExpiredNotice(null);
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
            await Promise.allSettled([
              supabase.auth.signOut({ scope: 'local' }),
              purgeAllAuthSecureStore(),
            ]);
            inactivityControllerRef.current?.stop();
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
          inactivityControllerRef.current?.start(Date.now());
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
      setSessionExpiredNotice(null);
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
          const accepted = await applySessionUser(data.user);
          if (accepted) {
            inactivityControllerRef.current?.start(Date.now());
          }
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
    inactivityControllerRef.current?.stop();
    const supabase = getSupabaseClient();
    await Promise.allSettled([
      supabase.auth.signOut({ scope: 'local' }),
      purgeAllAuthSecureStore(),
      clearLastActiveAt(),
    ]);
    proximityTracker.reset();
    setOfficialBlockNotice(null);
    setSessionExpiredNotice(null);
    setUser(null);
    setProfile(null);
  }, []);

  const clearOfficialBlockNotice = useCallback(() => {
    setOfficialBlockNotice(null);
  }, []);

  const clearSessionExpiredNotice = useCallback(() => {
    setSessionExpiredNotice(null);
  }, []);

  const recordUserActivity = useCallback(() => {
    inactivityControllerRef.current?.recordActivity();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        officialBlockNotice,
        clearOfficialBlockNotice,
        sessionExpiredNotice,
        clearSessionExpiredNotice,
        recordUserActivity,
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
