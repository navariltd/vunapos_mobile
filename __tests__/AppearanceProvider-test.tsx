import {
  act,
  cleanup,
  renderHook,
  waitFor,
} from "@testing-library/react-native";
import type { PropsWithChildren } from "react";

jest.mock("expo-router", () => ({
  ThemeProvider: ({ children }: PropsWithChildren) => children,
  DefaultTheme: { dark: false, colors: {} },
  DarkTheme: { dark: true, colors: {} },
}));

const mockGetItemAsync = jest.fn();
const mockSetItemAsync = jest.fn();
const mockSetBackgroundColorAsync = jest.fn();

jest.mock("expo-secure-store", () => ({
  getItemAsync: (...args: unknown[]) => mockGetItemAsync(...args),
  setItemAsync: (...args: unknown[]) => mockSetItemAsync(...args),
}));

jest.mock("expo-system-ui", () => ({
  setBackgroundColorAsync: (...args: unknown[]) =>
    mockSetBackgroundColorAsync(...args),
}));

jest.mock("expo-navigation-bar", () => ({
  NavigationBar: () => null,
}));

jest.mock("expo-status-bar", () => ({
  StatusBar: () => null,
}));

import {
  AppearanceProvider,
  resolveAppearance,
  useAppearance,
} from "@/theme/AppearanceProvider";
import { RestaurantThemeProvider } from "@/features/restaurant/components/RestaurantThemeProvider";
import { sellingPalettes, lightPalette } from "@/theme/tokens";

describe("appearance provider", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetItemAsync.mockResolvedValue(null);
    mockSetItemAsync.mockResolvedValue(undefined);
    mockSetBackgroundColorAsync.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await cleanup();
  });

  it("shares restaurant colours while keeping appearance persistence and other workspaces intact", async () => {
    function Wrapper({ children }: PropsWithChildren) {
      return <AppearanceProvider><RestaurantThemeProvider>{children}</RestaurantThemeProvider></AppearanceProvider>;
    }
    const restaurant = await renderHook(() => useAppearance(), { wrapper: Wrapper });
    await waitFor(() => expect(restaurant.result.current.isReady).toBe(true));
    expect(restaurant.result.current.palette).toBe(sellingPalettes.light);
    await act(async () => { await restaurant.result.current.setPreference("dark"); });
    expect(restaurant.result.current.palette).toBe(sellingPalettes.dark);
    expect(mockSetItemAsync).toHaveBeenLastCalledWith("vunapos_appearance_preference", "dark");
    const unscoped = await renderHook(() => useAppearance());
    expect(unscoped.result.current.palette).toBe(lightPalette);
  });

  it("resolves explicit and system appearance choices predictably", () => {
    expect(resolveAppearance("dark", "light")).toBe("dark");
    expect(resolveAppearance("light", "dark")).toBe("light");
    expect(resolveAppearance("system", "dark")).toBe("dark");
    expect(resolveAppearance("system", "unspecified")).toBe("light");
  });

  it("loads a saved preference before exposing the interactive appearance state", async () => {
    mockGetItemAsync.mockResolvedValue("dark");
    const hook = await renderHook(() => useAppearance(), {
      wrapper: AppearanceProvider,
    });

    await waitFor(() => expect(hook.result.current.isReady).toBe(true));
    expect(hook.result.current.preference).toBe("dark");
    expect(hook.result.current.appearance).toBe("dark");
    expect(mockSetBackgroundColorAsync).toHaveBeenLastCalledWith(sellingPalettes.dark.background);
  });

  it("persists a newly selected appearance and updates the active palette immediately", async () => {
    const hook = await renderHook(() => useAppearance(), {
      wrapper: AppearanceProvider,
    });

    await waitFor(() => expect(hook.result.current.isReady).toBe(true));
    await act(async () => {
      await hook.result.current.setPreference("dark");
    });

    expect(hook.result.current.appearance).toBe("dark");
    expect(mockSetItemAsync).toHaveBeenCalledWith(
      "vunapos_appearance_preference",
      "dark",
    );
  });
});
