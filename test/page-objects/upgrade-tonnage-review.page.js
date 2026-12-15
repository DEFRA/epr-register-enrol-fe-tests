import { Page } from 'page-objects/page'

// RA-497 (Figma 1:6235): the tonnage band upgrade draft before the
// declaration (/manage/{org}/{reg}/{mat}/upgrade-tonnage/review), laid out as
// the submitted in-year change application: one row (the band asked for, its
// application type and charge, and Change), then the admin fee notice and
// the total.
class UpgradeTonnageReviewPage extends Page {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  // RA-497 AC17: "We do not have a tonnage band recorded for this
  // accreditation, so we have shown it as Up to 500 tonnes. ...", only when
  // the accreditation has no band.
  get assumedBandBanner() {
    return $('[data-testid="assumed-band-banner"]')
  }

  get requestStatus() {
    return $('[data-testid="request-status"]')
  }

  // The first column's heading: Tonnage band.
  get sitesHeading() {
    return $('[data-testid="application-sites-heading"]')
  }

  // The one row: the band asked for, then "Current tonnage band: ...".
  get bandRow() {
    return $('[data-testid="application-site"]')
  }

  get newBand() {
    return this.bandRow.$('strong')
  }

  get requestType() {
    return $('[data-testid^="request-type-"]')
  }

  get charge() {
    return $('[data-testid="site-charge"]')
  }

  get changeNewBandLink() {
    return $('[data-testid="change-band-link"]')
  }

  get adminFeeNotice() {
    return $('[data-testid="admin-fee-notice"]')
  }

  get total() {
    return $('[data-testid="outstanding-total"]')
  }

  get continueButton() {
    return $('[data-testid="continue-button"]')
  }

  get cancelButton() {
    return $('[data-testid="cancel-button"]')
  }

  async changeNewBand() {
    await this.clickAndWaitForNextPage(this.changeNewBandLink)
  }

  async continueToDeclaration() {
    await this.clickAndWaitForNextPage(this.continueButton)
  }

  async cancel() {
    await this.clickAndWaitForNextPage(this.cancelButton)
  }
}

export default new UpgradeTonnageReviewPage()
