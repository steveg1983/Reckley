import React, { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { currentQuestion, subscribeToQuestions, type PendingQuestion } from '../../utils/askUser';

/** Draws whatever `utils/askUser` is asking. Mounted once, by `Layout`. */
export default function AskUserHost(): React.JSX.Element | null {
  const question = useSyncExternalStore(subscribeToQuestions, currentQuestion, currentQuestion);
  return question ? <Question question={question} /> : null;
}

function Question({ question }: { question: PendingQuestion }): React.JSX.Element {
  const id = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  // Focus starts on the answer that changes nothing, and goes back afterwards.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (cancelRef.current ?? confirmRef.current)?.focus();
    return () => opener?.focus({ preventScroll: true });
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    // Answered here, so a window open underneath neither closes nor takes focus.
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      question.answer(false);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      const next = document.activeElement === confirmRef.current ? cancelRef.current : confirmRef.current;
      next?.focus();
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[70] p-4"
      onKeyDown={handleKeyDown}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        className="bg-white dark:bg-gray-800 rounded-2xl p-6 w-full max-w-md shadow-xl"
      >
        <h3 id={`${id}-title`} className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">
          {question.title}
        </h3>
        <p id={`${id}-body`} className="text-gray-600 dark:text-gray-400 mb-4">
          {question.body}
        </p>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3">
          {question.canDecline && (
            <button
              ref={cancelRef}
              type="button"
              onClick={() => question.answer(false)}
              className="justify-center px-4 py-2 whitespace-nowrap border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              Cancel
            </button>
          )}
          <button
            ref={confirmRef}
            type="button"
            onClick={() => question.answer(true)}
            className={`justify-center px-4 py-2 rounded-lg ${
              question.destructive
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'bg-primary-action text-on-primary-action hover:bg-primary-action-hover'
            }`}
          >
            {question.confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
