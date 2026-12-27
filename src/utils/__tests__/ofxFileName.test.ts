import { describe, expect, it } from 'vitest';
import { ofxImportService } from '../../services/ofxImportService';
import { isOfxFileName } from '../ofxFileName';

describe('a statement by either of its names', () => {
  it('takes .ofx and .qfx, in any case, and nothing else', () => {
    expect(['a.ofx', 'a.QFX', 'my.bank.qfx'].map(isOfxFileName)).toEqual([true, true, true]);
    expect(['a.qif', 'qfx', 'a.qfx.csv'].map(isOfxFileName)).toEqual([false, false, false]);
  });

  it("reads a Quicken file, whose sign-on carries Quicken's own lines", () => {
    const parsed = ofxImportService.parseOFX(`OFXHEADER:100
DATA:OFXSGML
VERSION:102

<OFX><SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>20261201120000<LANGUAGE>ENG<INTU.BID>3000<INTU.USERID>someone</SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>GBP<BANKACCTFROM><BANKID>123456<ACCTID>12345678<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20261101<DTEND>20261130<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105<TRNAMT>-12.34<FITID>A1<NAME>CORNER SHOP</STMTTRN></BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`);
    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.transactions[0]).toMatchObject({ amount: -12.34, name: 'CORNER SHOP', fitId: 'A1' });
    expect(parsed.account).toMatchObject({ accountId: '12345678', bankId: '123456', accountType: 'CHECKING' });
    expect(parsed.currency).toBe('GBP');
  });
});
