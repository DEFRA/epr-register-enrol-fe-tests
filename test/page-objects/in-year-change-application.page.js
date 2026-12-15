import { Page } from 'page-objects/page'

// RA-600 (RA-777): a submitted in-year change application, its sites and
// charges, and the way back to paying what it owes (Figma: "In year change
// application"). RA-875: Cancel and Back return to the page it was opened
// from (`?from=manage` or `?from=change-requests`), else the manage page.
class InYearChangeApplicationPage extends Page {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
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

  get backLink() {
    return $('[data-testid="back-link"]')
  }

  get cancelLink() {
    return $('[data-testid="return-home"]')
  }

  // RA-899: a site's application type, by its change request item id (the
  // id in its View link, /change-requests/{itemId}).
  requestType(itemId) {
    return $(`[data-testid="request-type-${itemId}"]`)
  }

  async payApplicationCharge() {
    await this.clickAndWaitForNextPage(this.payApplicationChargeButton)
  }
}

export default new InYearChangeApplicationPage()
