import { FlatList, type FlatListProps, StyleSheet, View } from "react-native";

import { PosCartButton } from "./PosCartButton";
import { spacing } from "@/theme/tokens";

/** The retail catalogue layout. Each selling mode supplies its own rows, header and cart. */
export function PosSellingWorkspace<T extends { item_code: string }>({
  cartItemCount, onOpenCart, columns, keyExtractor, ...list
}: Pick<FlatListProps<T>, "data" | "extraData" | "renderItem" | "ListHeaderComponent" |
  "ListHeaderComponentStyle" | "ListEmptyComponent" | "refreshControl" | "stickyHeaderIndices" |
  "onEndReached" | "onEndReachedThreshold" | "ListFooterComponent" | "keyExtractor"> & {
  columns: 1 | 2 | 3 | 4;
  cartItemCount: number;
  onOpenCart?: () => void;
}) {
  return (
    <View style={styles.workspace}>
      <FlatList
        {...list}
        key={columns}
        columnWrapperStyle={columns > 1 ? styles.row : undefined}
        contentContainerStyle={styles.listContent}
        initialNumToRender={columns === 1 ? 12 : 8}
        keyboardShouldPersistTaps="handled"
        keyExtractor={keyExtractor ?? ((item) => item.item_code)}
        maxToRenderPerBatch={8}
        numColumns={columns}
        removeClippedSubviews={!list.stickyHeaderIndices?.length}
        showsVerticalScrollIndicator={false}
        testID="pos-home-catalogue-list"
        updateCellsBatchingPeriod={50}
        windowSize={7}
      />
      {onOpenCart && <PosCartButton itemCount={cartItemCount} onPress={onOpenCart} />}
    </View>
  );
}

const styles = StyleSheet.create({
  workspace: { flex: 1, position: "relative" },
  // 56px cart button + its 16px bottom offset + 8px clearance.
  listContent: { paddingBottom: 80 },
  row: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: spacing.sm },
});
