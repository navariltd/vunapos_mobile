import { render } from "@testing-library/react-native";
import { StyleSheet, Text, TextInput } from "react-native";
import { MobileField } from "@/components/forms/MobileField";

let mockWidth = 360;
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({ width: mockWidth, height: 800, scale: 1, fontScale: 1 }),
}));

describe("mobile border labels", () => {
  it.each([360, 768, 1024])(
    "preserves the field and adapts the label at %s",
    async (width) => {
      mockWidth = width;
      const screen = await render(
        <MobileField label={<Text style={{ marginTop: 16 }}>Reference</Text>}>
          <TextInput
            accessibilityLabel="Payment reference"
            value="ABC123"
            editable={false}
            multiline
          />
        </MobileField>,
      );
      const input = screen.getByLabelText("Payment reference");
      expect(input.props.value).toBe("ABC123");
      expect(input.props.editable).toBe(false);
      expect(input.props.multiline).toBe(true);
      const style = StyleSheet.flatten(
        screen.getByText("Reference").props.style,
      );
      expect(style.position).toBe(width < 768 ? "absolute" : undefined);
      expect(style.marginTop).toBe(width < 768 ? 0 : 16);
    },
  );
});
