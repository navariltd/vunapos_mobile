import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Pressable, TextInput, type TextInputProps, useWindowDimensions, View } from "react-native";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { radii, spacing, typography } from "@/theme/tokens";

/** Shared control only; each transaction owns quantity validation and commits. */
export function QuantityStepper({name,disabled,decreaseDisabled,increaseDisabled,onDecrease,onIncrease,error,...input}:{
  name:string; disabled?:boolean; decreaseDisabled?:boolean; increaseDisabled?:boolean;
  onDecrease:()=>void; onIncrease:()=>void;
  error?: string;
} & TextInputProps) {
  const palette=useSellingPalette(), compact=useWindowDimensions().width<600;
  const button=(increase:boolean)=>{
    const blocked=disabled || (increase?increaseDisabled:decreaseDisabled);
    return <Pressable accessibilityRole="button" accessibilityLabel={`${increase?"Increase":"Decrease"} quantity for ${name}`}
      disabled={blocked} onPress={increase?onIncrease:onDecrease}
      style={{height:44,width:compact?28:44,alignItems:"center",justifyContent:"center",backgroundColor:palette.surface,opacity:blocked?0.4:1}}>
      <MaterialCommunityIcons color={palette.onSurface} name={increase?"plus":"minus"} size={compact?16:18}/>
    </Pressable>;
  };
  return <View style={{borderWidth:1,borderColor:error?palette.error:palette.border,borderRadius:radii.md,overflow:"hidden",alignItems:"center",flexDirection:"row"}}>
    {button(false)}
    <TextInput inputMode="decimal" keyboardType="decimal-pad" selectTextOnFocus accessibilityLabel={`Quantity for ${name}`} editable={!disabled}
      {...input} accessibilityHint={error || input.accessibilityHint} style={[{backgroundColor:palette.surface,borderColor:error?palette.error:palette.border,borderLeftWidth:1,borderRightWidth:1,color:palette.onSurface,
        fontFamily:typography.fontFamily.medium,fontSize:typography.size.small,height:44,fontVariant:["tabular-nums"],includeFontPadding:false,
        lineHeight:typography.lineHeight.compact,width:Math.max(40,Math.min(104,(input.value?.length||0)*9+16)),paddingHorizontal:compact?4:spacing.xs,
        paddingVertical:0,textAlign:"center",textAlignVertical:"center"},input.style]}/>
    {button(true)}
  </View>;
}
