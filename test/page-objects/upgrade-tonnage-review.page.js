import { Page } from 'page-objects/page'
import { withTonnageCharges } from 'page-objects/tonnage-charges.mixin'

// RA-497 (Figma 1:6235): the tonnage band upgrade draft before the
// declaration (/manage/{org}/{reg}/{mat}/upgrade-tonnage/review): the
// current and new bands, then the charge (admin fee + the bands' fee
// difference).
class UpgradeTonnageReviewPage extends withTonnageCharges(Page) {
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

  get currentBand() {
    return $('[data-testid="row-current-band-value"]')
  }

  get newBand() {
    return $('[data-testid="row-new-band-value"]')
  }

  get changeNewBandLink() {
    return $('[data-testid="row-new-band-action"]')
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
