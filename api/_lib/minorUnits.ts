/**
 * Currency codes that mean a MINOR unit, and what one major unit holds.
 *
 * The lookup is deliberately CASE-SENSITIVE: 'GBp' (pence) and 'GBP' (pounds)
 * are different units to both price providers and differ only in case, so a
 * case-insensitive compare here would divide every UK ETF by 100. 'GBX' is
 * the other common spelling of pence and has no pounds twin.
 *
 * ZAc (South African cents) and ILA (Israeli agorot) follow the same pattern on
 * the JSE and TASE; they are listed so a holding on either exchange is right
 * the first time rather than after someone notices a 100x.
 */
export const MINOR_UNIT_CURRENCIES: Readonly<Record<string, { major: string; perMajor: number }>> = {
  GBp: { major: 'GBP', perMajor: 100 },
  GBX: { major: 'GBP', perMajor: 100 },
  ZAc: { major: 'ZAR', perMajor: 100 },
  ILA: { major: 'ILS', perMajor: 100 }
};

/** The major-unit code for a provider's currency word: 'GBp' is 'GBP'. */
export const majorCurrencyOf = (code: string): string =>
  MINOR_UNIT_CURRENCIES[code]?.major ?? code.toUpperCase();
