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

  get paymentReference() {
    return $('[data-testid="bank-payment-reference"]')
  }

  get backLink() {
    return $('[data-testid="back-link"]')
  }

  get returnHomeLink() {
    return $('[data-testid="return-home"]')
  }
}

export default new InYearBankTransferPage()
