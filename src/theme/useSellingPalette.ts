import { useAppearance } from "./AppearanceProvider";
import { sellingPalettes } from "./tokens";

export function useSellingPalette() {
  const { appearance } = useAppearance();
  return sellingPalettes[appearance === "dark" ? "dark" : "light"];
}
