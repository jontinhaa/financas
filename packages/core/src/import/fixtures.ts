/**
 * Extratos INVENTADOS para os testes (regra 9 do AGENTS.md): nomes, valores,
 * agência e conta não existem. O layout segue o que o Itaú e o Inter exportam.
 */

/** OFX 1.02 em SGML, como o Itaú exporta: Windows-1252, vírgula decimal, sem fechar folhas. */
export const OFX_ITAU_SGML = [
  'OFXHEADER:100',
  'DATA:OFXSGML',
  'VERSION:102',
  'SECURITY:NONE',
  'ENCODING:USASCII',
  'CHARSET:1252',
  'COMPRESSION:NONE',
  'OLDFILEUID:NONE',
  'NEWFILEUID:NONE',
  '',
  '<OFX>',
  '<SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>20261130120000[-3:BRT]<LANGUAGE>POR</SONRS></SIGNONMSGSRSV1>',
  '<BANKMSGSRSV1>',
  '<STMTTRNRS><TRNUID>1001',
  '<STATUS><CODE>0<SEVERITY>INFO</STATUS>',
  '<STMTRS><CURDEF>BRL',
  '<BANKACCTFROM><BANKID>0341<ACCTID>0000099999<ACCTTYPE>CHECKING</BANKACCTFROM>',
  '<BANKTRANLIST>',
  '<DTSTART>20261101000000[-3:BRT]',
  '<DTEND>20261130000000[-3:BRT]',
  '<STMTTRN>',
  '<TRNTYPE>DEBIT',
  '<DTPOSTED>20261103000000[-3:BRT]',
  '<TRNAMT>-45,90',
  '<FITID>20261103001',
  '<MEMO>PADARIA SÃO JOSÉ',
  '</STMTTRN>',
  '<STMTTRN>',
  '<TRNTYPE>DEBIT',
  '<DTPOSTED>20261103000000[-3:BRT]',
  '<TRNAMT>-5,00',
  '<FITID>20261103002',
  '<MEMO>CAFÉ DA PRAÇA',
  '</STMTTRN>',
  '<STMTTRN>',
  '<TRNTYPE>DEBIT',
  '<DTPOSTED>20261103000000[-3:BRT]',
  '<TRNAMT>-5,00',
  '<FITID>20261103003',
  '<MEMO>CAFÉ DA PRAÇA',
  '</STMTTRN>',
  '<STMTTRN>',
  '<TRNTYPE>CREDIT',
  '<DTPOSTED>20261105000000[-3:BRT]',
  '<TRNAMT>3500,00',
  '<FITID>20261105001',
  '<MEMO>TED RECEBIDA EMPRESA FICTICIA LTDA',
  '</STMTTRN>',
  '<STMTTRN>',
  '<TRNTYPE>DEBIT',
  '<DTPOSTED>20261110000000[-3:BRT]',
  '<TRNAMT>-189,32',
  '<FITID>20261110001',
  '<MEMO>PIX ENVIADO 10/11 AÇOUGUE BOI BOM',
  '</STMTTRN>',
  '<STMTTRN>',
  '<TRNTYPE>OTHER',
  '<DTPOSTED>20261112000000[-3:BRT]',
  '<TRNAMT>0,00',
  '<FITID>20261112001',
  '<MEMO>AJUSTE SEM VALOR',
  '</STMTTRN>',
  '</BANKTRANLIST>',
  '<LEDGERBAL><BALAMT>1234,56<DTASOF>20261130000000[-3:BRT]</LEDGERBAL>',
  '</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>',
  '',
].join('\r\n')

/** OFX 2.x em XML, UTF-8, ponto decimal, fechando todas as tags. */
export const OFX_INTER_XML = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<?OFX OFXHEADER="200" VERSION="211" SECURITY="NONE" OLDFILEUID="NONE" NEWFILEUID="NONE"?>
<OFX>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <STMTRS>
        <CURDEF>BRL</CURDEF>
        <BANKACCTFROM><BANKID>077</BANKID><ACCTID>11111111</ACCTID><ACCTTYPE>CHECKING</ACCTTYPE></BANKACCTFROM>
        <BANKTRANLIST>
          <DTSTART>20261101</DTSTART>
          <DTEND>20261130</DTEND>
          <STMTTRN>
            <TRNTYPE>DEBIT</TRNTYPE>
            <DTPOSTED>20261104</DTPOSTED>
            <TRNAMT>-32.50</TRNAMT>
            <FITID>a1</FITID>
            <NAME>Pix enviado</NAME>
            <MEMO>Pix enviado: "Cp :18236120-Restaurante Sabor &amp; Arte"</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>CREDIT</TRNTYPE>
            <DTPOSTED>20261106020000[0:GMT]</DTPOSTED>
            <TRNAMT>150.00</TRNAMT>
            <FITID>a2</FITID>
            <MEMO>Pix recebido: "Cp :00000000-Cliente Exemplo"</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>DEBIT</TRNTYPE>
            <DTPOSTED>20261120</DTPOSTED>
            <TRNAMT>-89.9</TRNAMT>
            <FITID>a3</FITID>
            <MEMO>Compra no debito - Mercado Bom Preço</MEMO>
          </STMTTRN>
        </BANKTRANLIST>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
</OFX>
`

/** CSV do Inter: título, período e saldo antes do cabeçalho; ponto e vírgula. */
export const CSV_INTER = [
  'Extrato Conta Corrente ',
  'Conta ;11111111',
  'Período ;01/11/2026 a 30/11/2026',
  'Saldo ;1.234,56',
  '',
  'Data Lançamento;Histórico;Descrição;Valor;Saldo',
  '04/11/2026;Pix enviado ;Restaurante Sabor e Arte;-32,50;1.202,06',
  '06/11/2026;Pix recebido ;Cliente Exemplo;150,00;1.352,06',
  '20/11/2026;Compra no debito ;Mercado Bom Preço;-89,90;1.262,16',
  '21/11/2026;Pagamento efetuado ;Conta de luz;-1.234,56;27,60',
  '',
].join('\r\n')

/** CSV do Itaú com cabeçalho e linhas de saldo do dia. */
export const CSV_ITAU = [
  'data;lançamento;ag./origem;valor (R$);saldos (R$)',
  '01/11/2026;SALDO ANTERIOR;;;1.000,00',
  '03/11/2026;PADARIA SAO JOSE;;-45,90;',
  '03/11/2026;CAFE DA PRACA;;-5,00;',
  '03/11/2026;CAFE DA PRACA;;-5,00;',
  '03/11/2026;SALDO DO DIA;;;944,10',
  '05/11/2026;"TED 341.0001 EMPRESA FICTICIA; LTDA";;3.500,00;',
  '31/02/2026;DATA QUEBRADA;;-1,00;',
  '',
].join('\n')

/** CSV do Itaú sem cabeçalho (data;lançamento;valor). */
export const CSV_ITAU_HEADERLESS = [
  '03/11/2026;PADARIA SAO JOSE;-45,90',
  '05/11/2026;TED RECEBIDA EMPRESA FICTICIA;3500,00',
  '',
].join('\n')

/** Fatura de cartão em OFX: compra negativa (ADR 0015). */
export const OFX_CREDIT_CARD = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
CHARSET:1252

<OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261103<TRNAMT>-10.00<MEMO>LOJA</STMTTRN>
</BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>
`
