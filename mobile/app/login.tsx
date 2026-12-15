// ============================================================
// STILL POINT Mobile Authentication Screen
// Clean, minimalist Citizen entry backed by Supabase Auth + expo-secure-store.
// Strictly blocks 'official' accounts with an inline notice.
// ============================================================

import React, { useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  AlertCircle,
  CheckCircle2,
  Lock,
  Mail,
  ShieldAlert,
  User,
} from 'lucide-react-native';
import { StillPointLogo } from '@/components/StillPointLogo';
import { Button, Card } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { isSupabaseConfigured } from '@/lib/config';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_SIZES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
} from '@/lib/theme';

export default function LoginScreen() {
  const router = useRouter();
  const {
    signInWithPassword,
    signUpCitizen,
    officialBlockNotice,
    clearOfficialBlockNotice,
    sessionExpiredNotice,
    clearSessionExpiredNotice,
  } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const passwordInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);

  const supabaseReady = isSupabaseConfigured();

  const handleSubmit = async () => {
    Keyboard.dismiss();
    setErrorMsg(null);
    setSuccessMsg(null);
    clearOfficialBlockNotice();
    clearSessionExpiredNotice();

    if (!email.trim() || !password.trim()) {
      setErrorMsg('Enter email and password.');
      return;
    }

    if (!email.trim().includes('@')) {
      setErrorMsg('Enter a valid email.');
      return;
    }

    if (mode === 'signup') {
      if (!fullName.trim()) {
        setErrorMsg('Enter your name.');
        return;
      }
      if (password.length < 6) {
        setErrorMsg('Password must be 6+ characters.');
        return;
      }
    }

    setSubmitting(true);
    try {
      console.log('[login] Submitting auth mode:', mode, 'supabaseReady:', supabaseReady);
      if (mode === 'signin') {
        const res = await signInWithPassword(email, password);
        console.log('[login] signInWithPassword result:', JSON.stringify(res));
        if (res.blockedOfficial) {
          return;
        }
        if (res.error) {
          setErrorMsg(res.error);
          return;
        }
        router.replace('/(tabs)/map');
      } else {
        const res = await signUpCitizen(email, password, fullName);
        console.log('[login] signUpCitizen result:', JSON.stringify(res));
        if (res.error) {
          setErrorMsg(res.error);
          return;
        }
        if (res.needsConfirmation) {
          setSuccessMsg('Account created. Check your email to verify.');
          setMode('signin');
          return;
        }
        router.replace('/(tabs)/map');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in.';
      console.error('[login] handleSubmit exception:', msg);
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Minimalist Website-Matched Brand Header */}
          <View style={styles.brandHeader}>
            <StillPointLogo
              size={58}
              variant="card"
              color={COLORS.moss}
              irisColor={COLORS.clay}
            />
            <Text style={styles.brandWordmark}>STILL POINT</Text>
            <Text style={styles.brandCaption}>Citizen Portal</Text>
          </View>

          {/* Official Role Guard Block Notice */}
          {officialBlockNotice ? (
            <View style={styles.officialBlockCard}>
              <View style={styles.officialBlockHeader}>
                <View style={styles.officialIconBox}>
                  <ShieldAlert size={18} color={COLORS.stone} />
                </View>
                <Text style={styles.officialTitle}>{officialBlockNotice.title}</Text>
              </View>

              <Text style={styles.officialMessage}>{officialBlockNotice.message}</Text>

              <Button
                title="Dismiss"
                variant="outline"
                size="sm"
                onPress={clearOfficialBlockNotice}
                style={styles.dismissBtn}
              />
            </View>
          ) : null}

          {sessionExpiredNotice ? (
            <View style={styles.envNotice}>
              <AlertCircle size={14} color={COLORS.clayText} />
              <Text style={styles.envNoticeText}>{sessionExpiredNotice}</Text>
            </View>
          ) : null}

          {!supabaseReady ? (
            <View style={styles.envNotice}>
              <AlertCircle size={14} color={COLORS.clayText} />
              <Text style={styles.envNoticeText}>Supabase env not configured.</Text>
            </View>
          ) : null}

          {/* Clean White Auth Card */}
          <Card variant="white" style={styles.formCard}>
            <View style={styles.segmentWrap}>
              <Pressable
                onPress={() => {
                  setMode('signin');
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                style={[styles.segmentBtn, mode === 'signin' && styles.segmentBtnActive]}
              >
                <Text
                  style={[styles.segmentText, mode === 'signin' && styles.segmentTextActive]}
                >
                  Sign In
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setMode('signup');
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                style={[styles.segmentBtn, mode === 'signup' && styles.segmentBtnActive]}
              >
                <Text
                  style={[styles.segmentText, mode === 'signup' && styles.segmentTextActive]}
                >
                  Sign Up
                </Text>
              </Pressable>
            </View>

            {errorMsg ? (
              <View style={styles.errorBox}>
                <AlertCircle size={15} color={COLORS.danger} />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {successMsg ? (
              <View style={styles.successBox}>
                <CheckCircle2 size={15} color={COLORS.moss} />
                <Text style={styles.successText}>{successMsg}</Text>
              </View>
            ) : null}

            <View style={styles.fields}>
              {mode === 'signup' ? (
                <View style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>Name</Text>
                  <View style={styles.inputRow}>
                    <User size={16} color={COLORS.moss} />
                    <TextInput
                      style={styles.textInput}
                      placeholder="Your name"
                      placeholderTextColor={COLORS.sage}
                      value={fullName}
                      onChangeText={setFullName}
                      autoCapitalize="words"
                    />
                  </View>
                </View>
              ) : null}

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Email</Text>
                <View style={styles.inputRow}>
                  <Mail size={16} color={COLORS.moss} />
                    <TextInput
                      style={styles.textInput}
                      placeholder="you@example.com"
                      placeholderTextColor={COLORS.sage}
                      value={email}
                      onChangeText={setEmail}
                      autoCapitalize="none"
                      keyboardType="email-address"
                      autoComplete="email"
                      returnKeyType="next"
                      onSubmitEditing={() => passwordInputRef.current?.focus()}
                    />
                  </View>
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>Password</Text>
                  <View style={styles.inputRow}>
                    <Lock size={16} color={COLORS.moss} />
                    <TextInput
                      ref={passwordInputRef}
                      style={styles.textInput}
                      placeholder="••••••••"
                      placeholderTextColor={COLORS.sage}
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry
                      autoComplete="password"
                      returnKeyType="go"
                      onSubmitEditing={handleSubmit}
                    />
                </View>
              </View>

              <Button
                title={mode === 'signin' ? 'Sign In' : 'Create Account'}
                variant="primary"
                size="lg"
                loading={submitting}
                onPress={handleSubmit}
                style={styles.submitBtn}
              />
            </View>
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.stone,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: SPACING.xl,
    gap: SPACING.lg,
  },
  brandHeader: {
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  brandWordmark: {
    fontFamily: FONT_FAMILIES.headingExtraBold,
    fontSize: FONT_SIZES['2xl'],
    color: COLORS.bark,
    letterSpacing: 0,
    width: '100%',
    textAlign: 'center',
    marginTop: 8,
  },
  brandCaption: {
    fontFamily: FONT_FAMILIES.sansMedium,
    fontSize: FONT_SIZES.md,
    color: COLORS.moss,
    letterSpacing: 0,
    width: '100%',
    textAlign: 'center',
  },
  officialBlockCard: {
    backgroundColor: 'rgba(168, 72, 53, 0.08)',
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.danger,
    padding: SPACING.base,
    gap: 10,
  },
  officialBlockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  officialIconBox: {
    width: 32,
    height: 32,
    borderRadius: RADII.md,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  officialTitle: {
    flex: 1,
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.md,
    color: COLORS.dangerText,
  },
  officialMessage: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.sm,
    color: COLORS.bark,
    lineHeight: 19,
  },
  dismissBtn: {
    borderColor: COLORS.danger,
  },
  envNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.md,
    backgroundColor: 'rgba(197, 138, 102, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(197, 138, 102, 0.3)',
  },
  envNoticeText: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    color: COLORS.clayText,
  },
  formCard: {
    padding: SPACING.lg,
    gap: 18,
  },
  segmentWrap: {
    flexDirection: 'row',
    backgroundColor: COLORS.chrome,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.linen,
    padding: 3,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: RADII.sm,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.linen,
  },
  segmentText: {
    fontFamily: FONT_FAMILIES.sansMedium,
    fontSize: FONT_SIZES.sm,
    color: COLORS.moss,
  },
  segmentTextActive: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    color: COLORS.bark,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: RADII.md,
    backgroundColor: 'rgba(168, 72, 53, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(168, 72, 53, 0.25)',
  },
  errorText: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.sm,
    color: COLORS.dangerText,
  },
  successBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: RADII.md,
    backgroundColor: 'rgba(94, 111, 99, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(94, 111, 99, 0.25)',
  },
  successText: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.sm,
    color: COLORS.bark,
  },
  fields: {
    gap: 14,
  },
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.xs,
    color: COLORS.moss,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.stone,
    borderWidth: 1,
    borderColor: COLORS.linen,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    height: 46,
  },
  textInput: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.md,
    color: COLORS.bark,
  },
  submitBtn: {
    marginTop: 4,
  },
});
