import { Page } from 'page-objects/page'

// "Duly make the application" — records the date the application charge was
// paid, moving the work item from Not started to Duly made.
class CmDulyMakePage extends Page {
  get dayInput() {
    return $('#payment-date-day')
  }

  get monthInput() {
    return $('#payment-date-month')
  }

  get yearInput() {
    return $('#payment-date-year')
  }

  // RA-782: absent for a type that is never charged, such as an ORS update.
  get paymentDateGroup() {
    return $('[data-testid="duly-making-payment-date"]')
  }

  get chargeAmount() {
    return $('[data-testid="duly-making-charge-amount"]')
  }

  get submitButton() {
    return $('[data-testid="duly-making-submit"]')
  }

  // RA-720: paid by card, the payment date is already known, and the page
  // instead asks to confirm every document has been submitted.
  get documentsSubmittedCheckbox() {
    return $('[data-testid="duly-making-documents-submitted"]')
  }

  get cardPaymentDate() {
    return $('[data-testid="duly-making-card-payment-date"]')
  }

  get paymentReference() {
    return $('[data-testid="duly-making-payment-reference"]')
  }

  get errorSummary() {
    return $('[data-testid="duly-making-error-summary"]')
  }

  async confirmDocumentsSubmitted() {
    // GOV.UK checkbox inputs are visually hidden behind their label.
    await this.clickReliably($('label[for="documentsSubmitted"]'))
  }

  async enterPaymentDate(date) {
    await this.dayInput.waitForDisplayed({ timeout: 30000 })
    await this.dayInput.setValue(String(date.getDate()))
    await this.monthInput.setValue(String(date.getMonth() + 1))
    await this.yearInput.setValue(String(date.getFullYear()))
  }

  async completeDulyMaking() {
    await this.clickReliably(this.submitButton)
  }
}

export default new CmDulyMakePage()
