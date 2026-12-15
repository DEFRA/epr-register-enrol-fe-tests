import { Page } from 'page-objects/page'

// RA-600 (RA-777): a submitted in-year change application, its sites and
// charges, and the way back to paying what it owes (Figma: "In year change
// application"). RA-875: Cancel and Back return to the page it was opened
// from (`?from=manage` or `?from=change-requests`), else the manage page.
// RA-497: a tonnage band upgrade's application has one row, the band asked
// for, under a "Tonnage band" column, and the admin fee notice above its total.
class InYearChangeApplicationPage extends Page {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  // The first column's heading: ORS, or Tonnage band for a tonnage band upgrade.
  get sitesHeading() {
    return $('[data-testid="application-sites-heading"]')
  }

  get sites() {
    return $$('[data-testid="application-site"]')
  }

  // Each row's charge, in row order ("-" where there is none).
  get siteCharges() {
    return $$('[data-testid="site-charge"]')
  }

  // Each row's application type, in row order (only rows with an item id).
  get requestTypes() {
    return $$('[data-testid^="request-type-"]')
  }

  get adminFeeNotice() {
    return $('[data-testid="admin-fee-notice"]')
  }

  get outstandingTotal() {
    return $('[data-testid="outstanding-total"]')
  }

  get payApplicationChargeButton() {
    return $('[data-testid="pay-application-charge"]')
  }

  // RA-776: once paid by card.
  get paymentSummaryLink() {
    return $('[data-testid="payment-summary-link"]')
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
