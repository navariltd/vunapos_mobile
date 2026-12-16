import { ComponentProps, createContext, useContext, useEffect, useState } from 'react';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { spacing } from '@/theme/tokens';

type KeyboardAwareFormScrollProps = ComponentProps<typeof KeyboardAwareScrollView>;
const FocusSpaceContext = createContext<((space: number) => void) | null>(null);

/** Reserve room below a focused picker for its results, not just the text input. */
export function useKeyboardPickerSpace(open: boolean, space = 192) {
  const reserve = useContext(FocusSpaceContext);
  useEffect(() => {
    if (!open || !reserve) return;
    reserve(space);
    return () => reserve(0);
  }, [open, reserve, space]);
}

/**
 * Shared scroll surface for native forms. It creates enough scroll range when
 * the keyboard is open, then keeps the focused field and its validation state
 * above the keyboard on Android and iOS.
 */
export function KeyboardAwareFormScroll({ bottomOffset = spacing.lg, children, keyboardShouldPersistTaps = 'handled', mode = 'layout', ...props }: KeyboardAwareFormScrollProps) {
  const [pickerSpace, setPickerSpace] = useState(0);
  return (
    <FocusSpaceContext.Provider value={setPickerSpace}>
    <KeyboardAwareScrollView
      {...props}
      bottomOffset={bottomOffset + pickerSpace}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      mode={mode}
    >
      {children}
    </KeyboardAwareScrollView>
    </FocusSpaceContext.Provider>
  );
}
