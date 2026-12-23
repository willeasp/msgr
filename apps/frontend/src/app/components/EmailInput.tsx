import Input from '../../sacred/components/Input';

interface EmailInputProps {
  readonly value: string;
  readonly onChange: (email: string) => void;
  readonly autoFocus?: boolean;
}

/** Where someone types their own email address. */
export function EmailInput({ value, onChange, autoFocus }: EmailInputProps) {
  return (
    <Input
      label="Email"
      // Text, not email, whose caret Sacred's Input can't read;
      // the keyboard, the autofill and the server still know it.
      type="text"
      inputMode="email"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      name="email"
      autoComplete="email"
      autoFocus={autoFocus}
      required
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
