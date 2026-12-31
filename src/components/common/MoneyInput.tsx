import { forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FocusEvent, type InputHTMLAttributes } from 'react';
import {
  formatMoneyForDisplay,
  reflectsEmittedValue,
  sanitizeMoneyKeystroke,
  stripGrouping
} from '../../utils/moneyInput';
import { isTouchScreen } from '../../utils/touchScreen';

// Everything a caller can still pass through to the underlying <input>. The
// money behaviour owns value/onChange/type/inputMode, and step/min/max are
// number-input concepts that a text field would silently ignore — grouping and
// sign are controlled by `decimals` and `allowNegative` instead.
type PassThroughInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'defaultValue' | 'onChange' | 'type' | 'inputMode' | 'step' | 'min' | 'max'
>;

export interface MoneyInputProps extends PassThroughInputProps {
  /** The caller's own state: an ungrouped numeric string ("1000000.5") or a number. */
  value: string | number | null | undefined;
  /** Receives the ungrouped raw text ("1000000.5", or '' when cleared) — never the grouped display. */
  onChange: (rawValue: string) => void;
  /** Permit a leading minus. Off by default: most money fields are non-negative. */
  allowNegative?: boolean;
  /** The width of a field that takes a minus, which has a box round it for its +/− button. */
  boxClassName?: string;
  /** Decimal places shown when idle, and the cap while typing. */
  decimals?: number;
  /** Select the whole amount on focus so typing replaces it (house behaviour). */
  selectOnFocus?: boolean;
}

/**
 * A money text field: grouped digits when idle, plain typing while focused.
 *
 * It reformats on blur rather than under the caret, matching the Edit
 * Transaction amount field — live regrouping fights the caret on every
 * thousands boundary.
 *
 * A phone's number pad has no minus key, so a field that takes one shows a
 * +/− button above itself while it is being typed in.
 */
const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(function MoneyInput(
  {
    value,
    onChange,
    allowNegative = false,
    decimals = 2,
    selectOnFocus = true,
    placeholder = '0.00',
    className = '',
    boxClassName = '',
    onBlur,
    onFocus,
    ...inputProps
  },
  forwardedRef
) {
  // What the user is currently typing, or null when the field just mirrors
  // `value`. Holding the raw string means the grouping is applied once, on
  // blur, instead of shifting the caret mid-amount.
  const [draft, setDraft] = useState<string | null>(null);
  const lastEmitted = useRef<string | null>(null);
  const localRef = useRef<HTMLInputElement | null>(null);
  const [offersSign, setOffersSign] = useState(false);
  /** Set while a change of sign waits to be drawn: whether every digit was selected. */
  const signChanged = useRef<{ allSelected: boolean } | null>(null);

  const setRefs = useCallback(
    (node: HTMLInputElement | null) => {
      localRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    },
    [forwardedRef]
  );

  // If the caller replaces the value behind us — a form reset after submit, a
  // background sync — the draft is stale and must give way, even mid-edit.
  useEffect(() => {
    if (lastEmitted.current === null) return;
    if (!reflectsEmittedValue(value, lastEmitted.current)) {
      lastEmitted.current = null;
      setDraft(null);
    }
  }, [value]);

  // Drawing a new value moves the caret, so the selection is put back: an amount
  // that typing would have replaced still is, and keeps its new sign.
  useLayoutEffect(() => {
    const change = signChanged.current;
    const input = localRef.current;
    if (!change || !input) return;
    signChanged.current = null;
    const end = input.value.length;
    input.setSelectionRange(change.allSelected ? Number(input.value.startsWith('-')) : end, end);
  });

  const enter = (typed: string): void => {
    const sanitized = sanitizeMoneyKeystroke(typed, { allowNegative, decimals });
    const raw = stripGrouping(sanitized);
    setDraft(sanitized);
    lastEmitted.current = raw;
    onChange(raw);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => enter(event.target.value);

  const changeSign = (): void => {
    const input = localRef.current;
    if (!input) return;
    const digits = input.value.replace(/^-/, '');
    const start = input.value.length - digits.length;
    signChanged.current = {
      allSelected: digits !== '' && (input.selectionStart ?? 0) <= start && input.selectionEnd === input.value.length
    };
    enter(start === 0 ? `-${digits}` : digits);
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>): void => {
    // Hand the field back to `value`, which renders grouped.
    setDraft(null);
    setOffersSign(false);
    lastEmitted.current = null;
    onBlur?.(event);
  };

  const handleFocus = (event: FocusEvent<HTMLInputElement>): void => {
    if (selectOnFocus) {
      localRef.current?.select();
    }
    setOffersSign(allowNegative && isTouchScreen());
    onFocus?.(event);
  };

  const field = (
    <input
      // A caller may still ask for autofill; everything below the spread is
      // what makes this a money field and is not negotiable.
      autoComplete="off"
      {...inputProps}
      ref={setRefs}
      type="text"
      inputMode="decimal"
      // A SPELL-CHECKED AMOUNT IS NONSENSE. This field is deliberately
      // `type="text"` so it can hold "1,234.50" while it is being typed — which
      // also hands it to the browser's dictionary, and a red underline under
      // somebody's opening balance says the app thinks the money is misspelled.
      // Autocapitalise has even less to answer for: there is no letter here it
      // could capitalise, and on a phone it puts the keyboard in the wrong
      // shift state to start a number.
      spellCheck={false}
      autoCapitalize="none"
      value={draft ?? formatMoneyForDisplay(value, decimals)}
      onChange={handleChange}
      onBlur={handleBlur}
      onFocus={handleFocus}
      placeholder={placeholder}
      className={className}
    />
  );
  if (!allowNegative) return field;

  return (
    // The field itself is left unpositioned: a caller may lay a currency symbol over it.
    <span className={`block ${boxClassName}`}>
      {offersSign && (
        <span className="relative block h-0">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Switch between plus and minus"
            // Pressing it must not take the caret, or the keyboard would close.
            onMouseDown={event => event.preventDefault()}
            onClick={changeSign}
            className="absolute bottom-full right-0 z-10 mb-1 flex min-w-[44px] items-center justify-center rounded-lg border border-gray-300 bg-white px-3 text-base font-semibold text-gray-900 shadow-md dark:border-gray-600 dark:bg-gray-700 dark:text-white"
          >
            +/−
          </button>
        </span>
      )}
      {field}
    </span>
  );
});

export default MoneyInput;
