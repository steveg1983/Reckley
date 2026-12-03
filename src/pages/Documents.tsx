import React from 'react';
import PageWrapper from '../components/PageWrapper';
import { AttachmentsLibrary } from '@service';

/**
 * Every file attached to a transaction. The list itself is `@service`'s:
 * the files are kept with the account, on the server.
 */
export default function Documents(): React.JSX.Element {
  return (
    <PageWrapper title="Documents">
      <AttachmentsLibrary />
    </PageWrapper>
  );
}
