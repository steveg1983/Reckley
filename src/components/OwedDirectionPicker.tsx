import type { OwedDirection } from '../utils/owedDirection';

/**
 * "Is this money you owe, or money you are owed?" (owner, 3 Dec 2026). One
 * picker for the add-account form and Account Settings, so the two cannot ask
 * it differently. The rule the answer feeds is utils/owedDirection.
 */

const OWED_CHOICES: ReadonlyArray<{ value: OwedDirection; label: string; description: string }> = [
  { value: 'owe', label: 'I owe it', description: 'A mortgage, car finance, a bank loan' },
  { value: 'owed', label: 'I am owed it', description: 'Money you have lent to someone' },
];

interface OwedDirectionPickerProps {
  /** Unique on the page: it names the group for a screen reader. */
  labelId: string;
  value: OwedDirection;
  onChange: (direction: OwedDirection) => void;
  disabled?: boolean;
}

export default function OwedDirectionPicker({
  labelId,
  value,
  onChange,
  disabled = false,
}: OwedDirectionPickerProps): React.JSX.Element {
  return (
    <div>
      <span id={labelId} className="block text-sm font-semibold text-gray-700 dark:text-gray-200 mb-2">
        Is this money you owe, or money you are owed?
      </span>
      <div role="group" aria-labelledby={labelId} className="grid grid-cols-2 gap-3">
        {OWED_CHOICES.map(choice => {
          const isSelected = value === choice.value;
          return (
            <button
              key={choice.value}
              type="button"
              onClick={() => onChange(choice.value)}
              disabled={disabled}
              aria-pressed={isSelected}
              className={`p-3 rounded-xl border-2 text-left transition-all duration-200 ${
                isSelected
                  ? 'border-primary bg-[#1a2332]/10 dark:bg-gray-700'
                  : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
              } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              {/* One child: a button lays its children out in a row. */}
              <div className="text-left">
                <div className={`text-sm font-medium ${isSelected ? 'text-primary' : 'text-gray-700 dark:text-gray-200'}`}>
                  {choice.label}
                </div>
                <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {choice.description}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
