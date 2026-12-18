import { browser } from '@wdio/globals'

import { Page } from 'page-objects/page'

// RA-667, RA-924: "This site will be added to your registration. Do you also
// want to add it to your accreditation?", at
// {managePath}/new-overseas-site/{itemId}/add-to-accreditation, shown after
// recycling operations when the registration's material has a current-year
// approved accreditation.
class NewOrsAddToAccreditationPage extends Page {
  get yesRadio() {
    return $('[data-testid="radio-yes"]')
  }

  get noRadio() {
    return $('[data-testid="radio-no"]')
  }

  get errorSummary() {
    return $('[data-testid="error-summary"]')
  }

  get errorMessage() {
    return $('[data-testid="add-to-accreditation-error"]')
  }

  // po9.19: the question for a new ORS, opened directly (as on returning to it).
  async open(managePath, itemId) {
    await browser.url(
      `${managePath}/new-overseas-site/${itemId}/add-to-accreditation`
    )
    await this.continueButton.waitForExist()
  }

  get continueButton() {
    return $('[data-testid="continue-button"]')
  }

  async continue() {
    await this.clickAndWaitForNextPage(this.continueButton)
  }

  // GOV.UK radio inputs are visually hidden (never "displayed"), so wait for
  // DOM presence and dispatch the click directly, as
  // add-ors-conditions-of-export.page.js does.
  async answer(addToAccreditation) {
    const radio = addToAccreditation ? this.yesRadio : this.noRadio
    await radio.waitForExist()
    await browser.execute((el) => el.click(), await radio)
    await this.continue()
  }
}

export default new NewOrsAddToAccreditationPage()
