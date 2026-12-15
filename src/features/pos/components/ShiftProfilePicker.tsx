import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import { useAppSession } from "@/features/auth/AppSessionProvider";
import { getVunaMethod } from "@/services/frappeClient";
import { useRootPosBootstrapSnapshot } from "@/sync/PosBootstrapSnapshot";
import { useAppearance } from "@/theme/AppearanceProvider";

function ProfileField({profile, onPress, expanded, busy}: {profile?: string; onPress?: () => void; expanded?: boolean; busy?: boolean}) {
  const {palette} = useAppearance();
  const phone = useWindowDimensions().width < 600;
  const [focused, setFocused] = useState(false);
  const floating = phone && Boolean(profile || expanded || busy || focused);
  const content = <Text style={{flex:1,color:palette.onSurface}}>{busy ? "Switching profile…" : profile || (phone && !floating ? "POS Profile" : "—")}</Text>;
  const style = {minHeight:44, borderWidth:1,borderRadius:8,borderColor:palette.border,backgroundColor:onPress ? palette.surfaceContainer : palette.surface,paddingHorizontal:12,flexDirection:"row" as const,alignItems:"center" as const,gap:8};
  return <View style={{gap:8}}>
    {!phone && <Text style={{color:palette.onSurface,fontWeight:"500"}}>POS Profile</Text>}
    {onPress ? <Pressable accessibilityRole="button" accessibilityLabel={profile ? `POS Profile: ${profile}` : "Select POS Profile"} accessibilityState={{expanded,disabled:busy}} disabled={busy} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onPress={onPress} style={style}>{content}<Text accessible={false} style={{color:palette.onSurfaceMuted}}>{expanded ? "▴" : "▾"}</Text></Pressable> : <View accessible accessibilityLabel={`POS Profile: ${profile || "Not selected"}`} style={style}>{content}</View>}
    {floating && <Text accessible={false} importantForAccessibility="no" pointerEvents="none" style={{position:"absolute",left:8,top:0,transform:[{translateY:"-50%"}],paddingHorizontal:4,fontSize:12,backgroundColor:palette.surface,color:palette.onSurfaceMuted}}>POS Profile</Text>}
  </View>;
}

export function ShiftProfilePicker({
  profile,
  onPending,
  readOnly,
}: {
  profile?: string;
  readOnly?: boolean;
  onPending: (value: boolean) => void;
}) {
  const snapshot = useRootPosBootstrapSnapshot();
  return snapshot && !readOnly ? (
    <AssignedProfiles
      profile={profile}
      reload={snapshot.reload}
      onPending={onPending}
    />
  ) : <ProfileField profile={profile}/>;
}
function AssignedProfiles({
  profile,
  reload,
  onPending,
}: {
  profile?: string;
  reload: NonNullable<ReturnType<typeof useRootPosBootstrapSnapshot>>["reload"];
  onPending: (value: boolean) => void;
}) {
  const { companyUrl, sessionId } = useAppSession();
  const { palette } = useAppearance();
  const [options, setOptions] = useState<
    { name: string; is_default?: boolean }[]
  >([]);
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!companyUrl || !sessionId) return;
    const controller = new AbortController();
    getVunaMethod<typeof options>(
      companyUrl,
      sessionId,
      "vunapos.api.profile.get_pos_profiles_for_user",
      {},
      controller.signal,
    )
      .then((rows) => {
        if (!controller.signal.aborted) setOptions(rows);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [companyUrl, sessionId]);
  if (options.length < 2) return <ProfileField profile={profile}/>;
  const filtered = options.filter((p) =>
    p.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <View>
      <ProfileField
        profile={profile} expanded={open} busy={busy}
        onPress={() => {
          setQuery("");
          setOpen(!open);
        }}
      />
      {open && (
        <View>
          <TextInput
            autoFocus
            accessibilityLabel="Search POS profiles"
            placeholder="Search POS profiles"
            placeholderTextColor={palette.onSurfaceMuted}
            style={{ color: palette.onSurface, minHeight: 44 }}
            value={query}
            onChangeText={setQuery}
          />
          <ScrollView
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            style={{ maxHeight: 180 }}
          >
            {filtered.map((p) => (
              <Pressable
                accessibilityRole="button"
                key={p.name}
                onPress={async () => {
                  setOpen(false);
                  if (p.name === profile) return;
                  setBusy(true);
                  onPending(true);
                  try {
                    await reload({ selectProfile: p.name });
                  } finally {
                    setBusy(false);
                    onPending(false);
                  }
                }}
                style={{ padding: 12 }}
              >
                <Text style={{ color: palette.onSurface }}>
                  {p.name}
                  {p.is_default ? " · Default" : ""}
                </Text>
              </Pressable>
            ))}
            {!filtered.length && (
              <Text style={{ color: palette.onSurfaceMuted }}>
                No matching profiles
              </Text>
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );
}
