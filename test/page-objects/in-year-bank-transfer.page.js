import { Page } from 'page-objects/page'

// RA-600 (RA-722): Figma V2 "Pay by bank transfer" for an in-year change: the
// regulator's bank details, the amount and the reference to quote.
class InYearBankTransferPage extends Page {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  get bankAmount() {
    return $('[data-testid="bank-amount"]')
  }

  // RA-835: shown only when the request includes a new ORS.
  get whatHappensNextHeading() {
    return $('[data-testid="bank-transfer-next-heading"]')
  }

  get newOrsParagraph() {
    return $('[data-testid="bank-transfer-new-ors"]')
  }

  get paymentReference() {
    return $('[data-testid="bank-payment-reference"]')
  }
}

export default new InYearBankTransferPage()
