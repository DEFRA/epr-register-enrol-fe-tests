import { Page } from 'page-objects/page'

// RA-776: Figma "Payment summary", a paid card payment's charges, to print or
// save. RA-497: Return to home goes to the manage page.
class InYearPaymentSummaryPage extends Page {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  get totalPaid() {
    return $('[data-testid="total-paid"]')
  }

  get returnHomeLink() {
    return $('[data-testid="return-home"]')
  }
}

export default new InYearPaymentSummaryPage()
