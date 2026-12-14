import { Page } from 'page-objects/page'

// RA-497 (Figma 1:6235): the tonnage band upgrade draft before the
// declaration (/manage/{org}/{reg}/{mat}/upgrade-tonnage/review): the
// current and new bands, then the charge (admin fee + the bands' fee
// difference).
class UpgradeTonnageReviewPage extends Page {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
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

  // A charge row's amount, by its key: admin-fee or tonnage-band.
  charge(key) {
    return $(`[data-testid="charge-${key}"]`)
  }

  get total() {
    return $('[data-testid="total"]')
  }

  get adminFeeNotice() {
    return $('[data-testid="admin-fee-notice"]')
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
