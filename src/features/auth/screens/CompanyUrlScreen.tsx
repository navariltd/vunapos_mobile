import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Button, HelperText, Text, TextInput } from "react-native-paper";

import { BrandMark } from "@/components/brand/BrandMark";
import { FadeIn } from "@/components/layout/FadeIn";
import { KeyboardAwareFormScroll } from "@/components/layout/KeyboardAwareFormScroll";
import { Screen } from "@/components/layout/Screen";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

export function CompanyUrlScreen() {
  const { palette } = useAppearance();
  const router = useRouter();
  const { companyUrl, saveCompanyUrl } = useAppSession();
  const [url, setUrl] = useState(companyUrl ?? "");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function handleContinue() {
    if (isSubmitting || !url.trim()) return;
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const result = await saveCompanyUrl(url);
      if (result.ok) {
        router.replace("/(auth)/sign-in");
      } else {
        setSubmitError(result.message);
      }
    } finally {
      setIsSubmitting(false);
    }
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
              Set up your workspace
            </Text>
          </View>

          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            disabled={isSubmitting}
            keyboardType="url"
            label="Company URL"
            mode="outlined"
            onChangeText={setUrl}
            onSubmitEditing={() => void handleContinue()}
            returnKeyType="go"
            outlineStyle={styles.inputOutline}
            outlineColor={palette.border}
            activeOutlineColor={palette.primary}
            style={[styles.input, { backgroundColor: palette.surface }]}
            placeholder="https://yourcompany.example.com"
            value={url}
          />
          {submitError ? (
            <HelperText type="error" visible accessibilityLiveRegion="polite">
              {submitError}
            </HelperText>
          ) : null}
          <Button
            contentStyle={styles.submitContent}
            disabled={!url.trim() || isSubmitting}
            loading={isSubmitting}
            mode="contained"
            buttonColor={palette.primary}
            textColor={palette.onPrimary}
            onPress={() => void handleContinue()}
            style={styles.submitButton}
          >
            {isSubmitting ? "Checking URL…" : "Continue"}
          </Button>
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
  input: { fontSize: typography.size.body },
  inputOutline: { borderRadius: radii.md },
  submitButton: { borderRadius: radii.md, marginTop: spacing.xs },
  submitContent: { minHeight: 48 },
});
