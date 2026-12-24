import Input from '../../sacred/components/Input';

interface EmailInputProps {
  readonly value: string;
  readonly onChange: (email: string) => void;
  readonly autoFocus?: boolean;
  readonly label?: string;
  /** For someone else's address, which the device can't fill in. */
  readonly someoneElses?: boolean;
  /** Shown, not to be changed. */
  readonly readOnly?: boolean;
}

/** Where someone types an email address, their own unless it says. */
export function EmailInput({
  value,
  onChange,
  autoFocus,
  label = 'Email',
  someoneElses = false,
  readOnly,
}: EmailInputProps) {
  return (
    <Input
      label={label}
      // Text, not email, whose caret Sacred's Input can't read;
      // the keyboard, the autofill and the server still know it.
      type="text"
      inputMode="email"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      name="email"
      autoComplete={someoneElses ? 'off' : 'email'}
      autoFocus={autoFocus}
      readOnly={readOnly}
      required
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
