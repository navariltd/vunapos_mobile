import { useEffect, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { ActivityIndicator, Text } from "react-native-paper";

import { searchCustomers } from "@/features/restaurant/api/restaurantApi";
import { restaurantErrorMessage } from "@/features/restaurant/api/restaurantClient";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import type { RestaurantCustomerDTO } from "@/features/restaurant/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

/** Find a customer by name, phone or ID (limited to the profile's customer groups). */
export function CustomerPickerSheet({
  onPick,
  onClose,
}: {
  onPick: (customer: RestaurantCustomerDTO) => void;
  onClose: () => void;
}) {
  const { palette } = useAppearance();
  const { connection, posProfile } = useRestaurant();
  const [query, setQuery] = useState("");
  const [state, setState] = useState<{ rows: RestaurantCustomerDTO[]; loading: boolean; error: string | null }>({
    rows: [],
    loading: true,
    error: null,
  });

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setState((current) => ({ ...current, loading: true }));
      searchCustomers(connection, { pos_profile: posProfile, query: query.trim() || undefined, limit: 30 })
        .then((rows) => active && setState({ rows, loading: false, error: null }))
        .catch((caught) => active && setState({ rows: [], loading: false, error: restaurantErrorMessage(caught, "Search failed.") }));
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [connection, posProfile, query]);

  return (
    <Sheet onClose={onClose} title="Choose customer" visible>
      <View style={[styles.searchField, { borderColor: palette.border, backgroundColor: palette.surface }]}>
        <Text style={[styles.searchLabel, styles.meta, { color: palette.onSurfaceMuted, backgroundColor: palette.surface }]}>Customer</Text>
        <TextInput accessibilityLabel="Search customers" autoFocus autoCorrect={false} autoCapitalize="none" autoComplete="off" onChangeText={setQuery} placeholder="Name, phone or ID" placeholderTextColor={palette.onSurfaceMuted} style={[styles.searchInput, { color: palette.onSurface }]} value={query} />
      </View>
      {state.loading ? <ActivityIndicator style={styles.loading} /> : null}
      {state.error ? <Text style={{ color: palette.error }}>{state.error}</Text> : null}
      {!state.loading && !state.error && !state.rows.length ? (
        <Text style={{ color: palette.onSurfaceMuted }}>No customers match.</Text>
      ) : null}
      {state.rows.map((row) => (
        <Pressable
          accessibilityRole="button"
          key={row.customer}
          onPress={() => onPick(row)}
          style={[styles.row, { backgroundColor: palette.surface, borderColor: palette.border }]}
        >
          <View style={styles.text}>
            <Text style={[styles.name, { color: palette.onSurface }]}>{row.customer_name}</Text>
            <Text style={[styles.meta, { color: palette.onSurfaceMuted }]}>
              {[row.mobile_no, row.customer !== row.customer_name ? row.customer : null].filter(Boolean).join(" · ") || row.customer_group}
            </Text>
          </View>
        </Pressable>
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  searchField: { borderWidth: 1, borderRadius: radii.md, marginTop: spacing.sm },
  searchLabel: { position: "absolute", top: -8, left: 12, paddingHorizontal: 4 },
  searchInput: { minHeight: 48, paddingHorizontal: spacing.md, fontFamily: typography.fontFamily.regular, fontSize: typography.size.body },
  loading: { padding: spacing.md },
  meta: { fontFamily: typography.fontFamily.regular, fontSize: typography.size.small },
  name: { fontFamily: typography.fontFamily.semibold, fontSize: typography.size.body },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 48, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  text: { gap: 2 },
});
