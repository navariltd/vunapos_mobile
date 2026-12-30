import { render } from "@testing-library/react-native";
import { StyleSheet, Text } from "react-native";
import { AuthFormScroll } from "@/components/layout/AuthFormScroll";

it("resizes the authentication viewport and keeps a bounded, scrollable form", async () => {
  const screen = await render(<AuthFormScroll testID="auth-form"><Text>Password</Text></AuthFormScroll>);
  const viewport = screen.getByTestId("auth-keyboard-viewport");
  expect(StyleSheet.flatten(viewport.props.style).flex).toBe(1);
  const form = screen.getByTestId("auth-form");
  expect(StyleSheet.flatten(form.props.style).flex).toBe(1);
  expect(form.props.keyboardShouldPersistTaps).toBe("handled");
});
