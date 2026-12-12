import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useState, type ComponentProps } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { List, Text } from "react-native-paper";
import { StockMoreSheet } from "@/features/stock/StockMoreSheet";

import { PosNavigationTab } from "@/features/pos/types";
import { useAppearance } from "@/theme/AppearanceProvider";
import { radii, spacing, typography } from "@/theme/tokens";

const navigationItems = [
  { icon: "home-outline", label: "Home", tab: "Home" },
  { icon: "receipt-text-outline", label: "Sales", tab: "Invoices" },
  { icon: "credit-card-outline", label: "Payments", tab: "Payments" },
] as const;

type PosBottomNavigationProps = {
  onOpenSettings?: () => void;
  stockProfile?: string;
  activeTab: PosNavigationTab;
  customersEnabled?: boolean;
  onTabChange: (tab: PosNavigationTab) => void;
  paymentsEnabled?: boolean;
};

export function PosBottomNavigation({
  onOpenSettings,
  stockProfile,
  activeTab,
  customersEnabled = false,
  onTabChange,
  paymentsEnabled = false,
}: PosBottomNavigationProps) {
  return <WorkspaceNavigation<PosNavigationTab> activeTab={activeTab} stockProfile={stockProfile}
    primary={navigationItems.filter(item=>item.tab !== "Payments" || paymentsEnabled)}
    closeShift="Close Shift" showMore onTabChange={onTabChange}
    actions={[
      ...(customersEnabled ? [{label:"Customers",icon:"account-group-outline" as const, run:()=>onTabChange("Customers")}] : []),
      ...(onOpenSettings ? [{label:"Profile & settings",icon:"account-circle-outline" as const,run:onOpenSettings}] : []),
    ]}/>;
}

type Icon = ComponentProps<typeof MaterialCommunityIcons>["name"];
/** Shared order and behavior; each workspace supplies only authorized destinations. */
export function WorkspaceNavigation<T extends string>({activeTab,primary,closeShift,showMore,
  actions,onTabChange,stockProfile,bottomInset}:{
  activeTab?:string; primary: readonly {tab:T;label:string;icon:Icon}[];
  closeShift?:T; showMore:boolean; actions:{label:string;icon:Icon;run:()=>void}[];
  onTabChange:(tab:T)=>void; stockProfile?:string; bottomInset?:number;
}) {
  const [open,setOpen]=useState(false);
  return <><WorkspaceBottomBar<T | "__more"> activeTab={activeTab} bottomInset={bottomInset}
    items={[...primary,
      ...(showMore ? [{tab:"__more" as const,label:"More",icon:"dots-horizontal" as const,menuExpanded:open}] : []),
      ...(closeShift ? [{tab:closeShift,label:"Close Shift",icon:"logout-variant" as const}] : [])]}
    onTabChange={tab=>tab==="__more" ? setOpen(true) : onTabChange(tab as T)} />
    {showMore && <StockMoreSheet profile={stockProfile} visible={open} onClose={()=>setOpen(false)}>
      {actions.map(({label,icon,run})=><List.Item key={label} title={label}
        left={p=><List.Icon {...p} icon={icon}/>} onPress={()=>{setOpen(false);run()}}/>)}
    </StockMoreSheet>}
  </>;
}

export function WorkspaceBottomBar<T extends string>({ activeTab, items, onTabChange, bottomInset = 0 }: {
  activeTab: string | undefined;
  items: readonly { tab: T; label: string; icon: ComponentProps<typeof MaterialCommunityIcons>["name"]; disabled?: boolean; menuExpanded?: boolean }[];
  onTabChange: (tab: T) => void;
  bottomInset?: number;
}) {
  const { palette } = useAppearance();

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.navigation,
        { backgroundColor: palette.surface, borderTopColor: palette.border, paddingBottom: bottomInset },
      ]}
    >
      {items.map(({ icon, label, tab, disabled, menuExpanded }) => {
        const isActive = menuExpanded === undefined && tab === activeTab;
        const color = isActive ? palette.onPrimary : palette.onSurfaceMuted;
        const itemContent = (
          <>
            <MaterialCommunityIcons color={color} name={icon} size={19} />
            <Text style={[styles.label, { color }]}>{label}</Text>
          </>
        );

        if (!disabled) {
          return (
            <Pressable
              accessibilityLabel={label}
              accessibilityRole={menuExpanded === undefined ? "tab" : "button"}
              accessibilityState={menuExpanded === undefined ? { selected: isActive } : { expanded: menuExpanded }}
              key={tab}
              onPress={() => onTabChange(tab)}
              style={[
                styles.item,
                isActive && { backgroundColor: palette.primary },
              ]}
            >
              {itemContent}
            </Pressable>
          );
        }

        return (
          <View
            accessibilityLabel={label}
            accessibilityRole="tab"
            accessibilityState={{ disabled: true }}
            key={tab}
            style={styles.item}
          >
            {itemContent}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  item: {
    alignItems: "center",
    borderRadius: radii.md,
    flex: 1,
    gap: 2,
    justifyContent: "center",
    minHeight: 52,
    paddingHorizontal: 2,
  },
  label: {
    fontFamily: typography.fontFamily.medium,
    fontSize: 10,
  },
  navigation: {
    borderTopWidth: 1,
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingTop: spacing.xs,
  },
});
