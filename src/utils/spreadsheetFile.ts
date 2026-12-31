/** What SheetJS wrote, as a file with the type a phone needs to know what it is. */
export function spreadsheetFile(bytes: ArrayBuffer): Blob {
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
