import { Page } from 'page-objects/page'

// RA-600 (RA-777): a submitted in-year change application, its sites and
// charges, and the way back to paying what it owes (Figma: "In year change
// application").
class InYearChangeApplicationPage extends Page {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  get paymentState() {
    return $('[data-testid="payment-state"]')
  }

  get sites() {
    return $$('[data-testid="application-site"]')
  }

  get outstandingTotal() {
    return $('[data-testid="outstanding-total"]')
  }

  get payApplicationChargeButton() {
    return $('[data-testid="pay-application-charge"]')
  }

  async payApplicationCharge() {
    await this.clickAndWaitForNextPage(this.payApplicationChargeButton)
  }
}

export default new InYearChangeApplicationPage()
