import React from 'react';

/**
 * A name that may go onto a second line after a slash. Browsers see
 * "Telephone/Broadband/Sky" as one word, and split it in the middle of one.
 *
 * Inside a button, put it in a span: a button is a flex row on a touch screen,
 * where the pieces of a name would each become a column.
 */
export function BreakableName({ name }: { name: string }): React.JSX.Element {
  const parts = name.split('/');
  return (
    <>
      {parts.map((part, index) => (
        <React.Fragment key={index}>
          {index > 0 && <>/<wbr /></>}
          {part}
        </React.Fragment>
      ))}
    </>
  );
}
