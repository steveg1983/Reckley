import { isDemoMode } from '../../utils/demoMode';
import { userIdService } from '../userIdService';
import { createAttachmentMarks } from './attachmentMarks';

/** The paperclips of the signed-in account. The store itself is loaded only when they are asked for. */
export const cloudAttachmentMarks = createAttachmentMarks(
  () => (isDemoMode() ? null : userIdService.getCurrentDatabaseUserId()),
  async () => (await import('./attachmentStore')).listAttachments()
);
