import { describe, it, expect } from 'vitest';
import {
  ATTACHMENT_ALLOWANCE_BYTES,
  ATTACHMENT_MAX_FILE_BYTES,
  attachmentFailureSentence,
  attachmentMimeType,
  formatBytes,
  refuseAttachment
} from './attachmentRules';

const MB = 1024 * 1024;

describe('attachmentMimeType', () => {
  it('keeps pictures and PDFs, and nothing else', () => {
    expect(attachmentMimeType({ name: 'receipt.jpg', type: 'image/jpeg' })).toBe('image/jpeg');
    expect(attachmentMimeType({ name: 'invoice.pdf', type: 'application/pdf' })).toBe('application/pdf');
    expect(attachmentMimeType({ name: 'sheet.xlsx', type: 'application/vnd.ms-excel' })).toBeNull();
    expect(attachmentMimeType({ name: 'letter.docx', type: 'application/msword' })).toBeNull();
  });

  it('stores the older spelling of JPEG as the real one', () => {
    expect(attachmentMimeType({ name: 'a.jpg', type: 'image/jpg' })).toBe('image/jpeg');
  });

  it('asks the extension only when the browser reports no type', () => {
    expect(attachmentMimeType({ name: 'IMG_0001.HEIC', type: '' })).toBe('image/heic');
    expect(attachmentMimeType({ name: 'no-extension', type: '' })).toBeNull();
    // A reported type is never overruled by the name.
    expect(attachmentMimeType({ name: 'pretend.pdf', type: 'text/html' })).toBeNull();
  });
});

describe('refuseAttachment', () => {
  it('admits a picture that fits', () => {
    expect(refuseAttachment({ name: 'receipt.png', type: 'image/png', size: 2 * MB }, 0, ATTACHMENT_ALLOWANCE_BYTES)).toBeNull();
  });

  it('admits a file of exactly 10 MB and refuses one byte more', () => {
    expect(refuseAttachment({ name: 'a.pdf', type: 'application/pdf', size: ATTACHMENT_MAX_FILE_BYTES }, 0, ATTACHMENT_ALLOWANCE_BYTES)).toBeNull();
    expect(refuseAttachment({ name: 'a.pdf', type: 'application/pdf', size: ATTACHMENT_MAX_FILE_BYTES + 1 }, 0, ATTACHMENT_ALLOWANCE_BYTES)).toBe(
      'a.pdf was not attached. It is 10 MB, and a file can be up to 10 MB.'
    );
  });

  it('refuses another kind of file, naming what is kept', () => {
    expect(refuseAttachment({ name: 'sheet.xlsx', type: 'application/vnd.ms-excel', size: 10 }, 0, ATTACHMENT_ALLOWANCE_BYTES)).toBe(
      'sheet.xlsx was not attached. Attachments can be pictures or PDFs.'
    );
  });

  it('refuses an empty file', () => {
    expect(refuseAttachment({ name: 'a.pdf', type: 'application/pdf', size: 0 }, 0, ATTACHMENT_ALLOWANCE_BYTES)).toBe(
      'a.pdf was not attached. The file is empty.'
    );
  });

  it('admits a file that exactly fills the allowance and refuses one that passes it', () => {
    const used = ATTACHMENT_ALLOWANCE_BYTES - MB;
    expect(refuseAttachment({ name: 'a.pdf', type: 'application/pdf', size: MB }, used, ATTACHMENT_ALLOWANCE_BYTES)).toBeNull();
    expect(refuseAttachment({ name: 'a.pdf', type: 'application/pdf', size: MB + 1 }, used, ATTACHMENT_ALLOWANCE_BYTES)).toBe(
      'a.pdf was not attached. It would take this account past its 1 GB of attachments. Delete some to make room.'
    );
  });
});

describe('formatBytes', () => {
  it('reads as a person would say it', () => {
    expect(formatBytes(900)).toBe('900 B');
    expect(formatBytes(640 * 1024)).toBe('640 KB');
    expect(formatBytes(1.4 * MB)).toBe('1.4 MB');
    expect(formatBytes(ATTACHMENT_ALLOWANCE_BYTES)).toBe('1 GB');
  });
});

describe('attachmentFailureSentence', () => {
  it('turns a named refusal into its sentence', () => {
    expect(attachmentFailureSentence({ message: 'attachment_allowance_full: this file would take the account past…' })).toBe(
      'This file would take the account past its 1 GB of attachments. Delete some to make room.'
    );
    expect(attachmentFailureSentence({ message: 'plan_required: this account holds no plan…' })).toBe(
      'This account holds no plan, so files can be opened and deleted but not added.'
    );
  });

  it("words storage's own refusals", () => {
    expect(attachmentFailureSentence({ message: 'The object exceeded the maximum allowed size' })).toBe(
      'A file can be up to 10 MB.'
    );
    expect(attachmentFailureSentence({ message: 'new row violates row-level security policy' })).toBe(
      'The file could not be saved to this account. Nothing was attached.'
    );
  });

  it('never shows a person a raw error', () => {
    expect(attachmentFailureSentence(new Error('TypeError: Failed to fetch'))).toBe(
      'The file could not be attached. Check the connection and try again.'
    );
    expect(attachmentFailureSentence(null)).toBe('The file could not be attached. Check the connection and try again.');
  });
});
