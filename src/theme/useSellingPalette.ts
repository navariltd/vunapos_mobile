import { useAppearance } from "./AppearanceProvider";

export function useSellingPalette() {
  return useAppearance().palette;
}
