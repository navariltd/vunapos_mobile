import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { Button, HelperText, Text, TextInput } from "react-native-paper";

import { BrandMark } from "@/components/brand/BrandMark";
import { FadeIn } from "@/components/layout/FadeIn";
import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { Screen } from "@/components/layout/Screen";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

export function SignInScreen() {
  const { palette } = useAppearance();
  const router = useRouter();
  const { authState, companyUrl, signIn } = useAppSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const emailHasError = attemptedSubmit && email.trim().length === 0;
  const passwordHasError = attemptedSubmit && password.length === 0;

  async function handleSubmit() {
    if (isSubmitting) return;
    setAttemptedSubmit(true);
    setSubmitError(null);

    if (!email.trim() || !password) {
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await signIn(email, password);
      if (result.ok) {
        // The root route picks the Retail or Restaurant workspace for this profile.
        router.replace("/");
      } else if ("requiresPasswordReset" in result) {
        router.replace("/(auth)/reset-password");
      } else {
        setSubmitError(result.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!companyUrl) {
    return <Redirect href="/(auth)/company-url" />;
  }

  return (
    <Screen style={{ backgroundColor: palette.surface }}>
      <KeyboardAwareFormScroll contentContainerStyle={styles.content} style={styles.keyboardView}>
        <FadeIn style={styles.workspace}>
          <View style={styles.brand}>
            <BrandMark size="small" />
            <Text style={[styles.brandName, { color: palette.onSurface }]}>VunaPOS</Text>
          </View>

          <View style={styles.heading}>
            <Text accessibilityRole="header" style={[styles.title, { color: palette.onSurface }]}>
              Sign in
            </Text>
            <Text style={[styles.subtitle, { color: palette.onSurfaceMuted }]}>
              Enter your account details to continue.
            </Text>
          </View>

          {authState === "sessionExpired" ? (
            <View style={[styles.expiredSessionNotice, {
              backgroundColor: palette.errorSurface, borderColor: palette.error,
            }]}>
              <Text accessibilityLiveRegion="polite"
                style={[styles.expiredSessionText, { color: palette.onError }]}>
                Your session has expired. Sign in again to continue.
              </Text>
            </View>
          ) : null}

          <View style={styles.fields}>
            <View>
              <TextInput
                autoCapitalize="none"
                autoComplete="username"
                autoCorrect={false}
                disabled={isSubmitting}
                error={emailHasError}
                label="Email, phone, or username"
                mode="outlined"
                onChangeText={setEmail}
                outlineStyle={styles.inputOutline}
                outlineColor={palette.border}
                activeOutlineColor={palette.primary}
                style={[styles.input, { backgroundColor: palette.surface }]}
                placeholder="Enter your sign-in ID"
                returnKeyType="next"
                value={email}
              />
              {emailHasError ? <HelperText type="error" visible>Enter your sign-in ID.</HelperText> : null}
            </View>
            <View>
              <TextInput
                autoComplete="current-password"
                disabled={isSubmitting}
                error={passwordHasError}
                label="Password"
                mode="outlined"
                onChangeText={setPassword}
                outlineStyle={styles.inputOutline}
                outlineColor={palette.border}
                activeOutlineColor={palette.primary}
                style={[styles.input, { backgroundColor: palette.surface }]}
                returnKeyType="done"
                onSubmitEditing={() => void handleSubmit()}
                right={<TextInput.Icon
                  icon={passwordVisible ? "eye-off-outline" : "eye-outline"}
                  accessibilityLabel={passwordVisible ? "Hide password" : "Show password"}
                  onPress={() => setPasswordVisible(visible => !visible)}
                />}
                secureTextEntry={!passwordVisible}
                value={password}
              />
              {passwordHasError ? <HelperText type="error" visible>Enter your password.</HelperText> : null}
            </View>
          </View>

          {submitError ? <HelperText type="error" visible accessibilityLiveRegion="polite">
            {submitError}
          </HelperText> : null}

          <Button
            contentStyle={styles.submitContent}
            disabled={isSubmitting}
            loading={isSubmitting}
            mode="contained"
            buttonColor={palette.primary}
            textColor={palette.onPrimary}
            onPress={() => void handleSubmit()}
            style={styles.submitButton}
          >
            {isSubmitting ? "Signing in…" : "Sign in"}
          </Button>
          <Button
            mode="text"
            disabled={isSubmitting}
            textColor={palette.onSurfaceMuted}
            onPress={() => router.push("/(auth)/forgot-password")}
            contentStyle={styles.secondaryContent}
            style={styles.secondaryButton}
          >
            Forgot password?
          </Button>

          <View style={[styles.site, { borderTopColor: palette.border }]}>
            <Button
              mode="text"
              disabled={isSubmitting}
              textColor={palette.onSurfaceMuted}
              onPress={() => router.push("/(auth)/company-url")}
              contentStyle={styles.secondaryContent}
            >
              Change site
            </Button>
          </View>
        </FadeIn>
      </KeyboardAwareFormScroll>
    </Screen>
  );
}

const styles = StyleSheet.create({
  keyboardView: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  workspace: { width: "100%", maxWidth: 440, alignSelf: "center", gap: spacing.md },
  brand: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  brandName: { fontFamily: typography.fontFamily.semibold, fontSize: 18 },
  heading: { gap: spacing.xs, marginBottom: spacing.xs },
  title: { fontFamily: typography.fontFamily.semibold, fontSize: 24, lineHeight: 32 },
  subtitle: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    lineHeight: typography.lineHeight.body,
  },
  expiredSessionNotice: { borderRadius: radii.md, borderWidth: 1, padding: spacing.sm },
  expiredSessionText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.size.small,
    lineHeight: typography.lineHeight.body,
  },
  fields: { gap: spacing.sm },
  input: { fontSize: typography.size.body },
  inputOutline: { borderRadius: radii.md },
  submitButton: { borderRadius: radii.md, marginTop: spacing.xs },
  submitContent: { minHeight: 48 },
  secondaryContent: { minHeight: 44 },
  secondaryButton: { alignSelf: "center" },
  site: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.xs, alignItems: "center" },
});
