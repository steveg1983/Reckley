import React, { useState } from 'react';
import { Modal, ModalBody, ModalFooter } from './common/Modal';

export interface TemplateName {
  name: string;
  description: string;
}

interface SaveTemplateModalProps {
  onSave: (template: TemplateName) => void;
  onClose: () => void;
}

const FIELD =
  'w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-900 dark:text-white';
const LABEL = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';

/** What to call an export the person wants to keep. */
export default function SaveTemplateModal({ onSave, onClose }: SaveTemplateModalProps): React.JSX.Element {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const ready = name.trim() !== '';

  const handleSubmit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (ready) onSave({ name: name.trim(), description: description.trim() });
  };

  return (
    <Modal isOpen onClose={onClose} title="Save as template" size="sm">
      <form onSubmit={handleSubmit}>
        <ModalBody className="space-y-4">
          <div>
            <label htmlFor="template-name" className={LABEL}>Name</label>
            <input
              id="template-name"
              type="text"
              value={name}
              onChange={event => setName(event.target.value)}
              autoFocus
              className={FIELD}
            />
          </div>
          <div>
            <label htmlFor="template-description" className={LABEL}>Description (optional)</label>
            <input
              id="template-description"
              type="text"
              value={description}
              onChange={event => setDescription(event.target.value)}
              className={FIELD}
            />
          </div>
        </ModalBody>
        <ModalFooter>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!ready}
              className="px-4 py-2 bg-primary-action text-on-primary-action rounded-lg hover:bg-primary-action-hover disabled:opacity-50"
            >
              Save
            </button>
          </div>
        </ModalFooter>
      </form>
    </Modal>
  );
}
