/**
 * Stands in for `fast-xml-parser` in both builds (21 KB gzipped with what it
 * brings). `mdb-reader` uses it for one thing: reading how a password-protected
 * Access 2010+ database was encrypted. A Microsoft Money file is never one;
 * its encryption is undone by services/import/msMoney/mnyDecrypt first.
 *
 * It throws when USED and not when loaded: mdb-reader makes one as it loads.
 */
export class XMLParser {
  parse(): never {
    throw new Error('Password-protected Access databases cannot be read. Remove the fast-xml-parser alias from both Vite configs first.');
  }
}
