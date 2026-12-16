import { render } from '@testing-library/react-native';
import { Text } from 'react-native';

import { KeyboardAwareFormScroll, useKeyboardPickerSpace } from '@/components/layout/KeyboardAwareFormScroll';
import { spacing } from '@/theme/tokens';

describe('KeyboardAwareFormScroll', () => {
  it('reserves result space while a picker is open and releases it on dismissal', async () => {
    function Picker({ open }: { open: boolean }) {
      useKeyboardPickerSpace(open);
      return <Text>Customer</Text>;
    }
    const screen = await render(<KeyboardAwareFormScroll testID="form"><Picker open /></KeyboardAwareFormScroll>);
    expect(screen.getByTestId('form').props.bottomOffset).toBe(spacing.lg + 192);
    await screen.rerender(<KeyboardAwareFormScroll testID="form"><Picker open={false} /></KeyboardAwareFormScroll>);
    expect(screen.getByTestId('form').props.bottomOffset).toBe(spacing.lg);
  });
  it('uses layout mode, preserves taps, and keeps space below a focused field', async () => {
    const screen = await render(
      <KeyboardAwareFormScroll testID="keyboard-aware-form">
        <Text>Form field</Text>
      </KeyboardAwareFormScroll>,
    );

    const form = screen.getByTestId('keyboard-aware-form');
    expect(form.props.bottomOffset).toBe(spacing.lg);
    expect(form.props.keyboardShouldPersistTaps).toBe('handled');
    expect(form.props.mode).toBe('layout');
  });
});
