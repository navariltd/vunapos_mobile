import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, type ScrollViewProps } from "react-native";

/** Resize the auth viewport instead of relying on focused-input tracking. */
export function AuthFormScroll({ children, style, ...props }: ScrollViewProps) {
  return (
    <KeyboardAvoidingView
      testID="auth-keyboard-viewport"
      style={styles.viewport}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        {...props}
        style={[styles.viewport, style]}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ viewport: { flex: 1 } });
