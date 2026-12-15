import { Page } from 'page-objects/page'

// RA-497: "Tonnage band upgrade" (/manage/{org}/{reg}/{mat}/upgrade-tonnage/band),
// where the Upgrade tonnage link starts a request: the current band in an
// inset, then a radio for each higher band only.
class UpgradeTonnageBandPage extends Page {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  // RA-497 AC17: "We do not have a tonnage band recorded for this
  // accreditation, so we have shown it as Up to 500 tonnes. ...", only when
  // the accreditation has no band.
  get assumedBandBanner() {
    return $('[data-testid="assumed-band-banner"]')
  }

  // "Your current tonnage band is <band>".
  get currentBand() {
    return $('[data-testid="current-band"]')
  }

  get bandRadios() {
    return $$('[data-testid="band-radios"] input[type="radio"]')
  }

  // band is the backend's name for it: UpTo500, UpTo5000, UpTo10000 or
  // Over10000.
  band(band) {
    return $(`[data-testid="band-${band}"]`)
  }

  bandLabel(band) {
    return $(`[data-testid="band-label-${band}"]`)
  }

  get continueButton() {
    return $('[data-testid="continue-button"]')
  }

  get errorSummary() {
    return $('[data-testid="error-summary"]')
  }

  get fieldError() {
    return $('[data-testid="field-error"]')
  }

  // The bands offered, in page order.
  async bandValues() {
    const values = []
    for (const radio of [...(await this.bandRadios)]) {
      values.push(await radio.getAttribute('value'))
    }
    return values
  }

  async chooseBand(band) {
    await this.bandLabel(band).click()
    await this.saveAndContinue()
  }

  async saveAndContinue() {
    await this.clickAndWaitForNextPage(this.continueButton)
  }
}

export default new UpgradeTonnageBandPage()
