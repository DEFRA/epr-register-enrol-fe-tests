import { Page } from 'page-objects/page'

class PrnTonnagePage extends Page {
  open(appId) {
    return super.open(`/accreditation/tonnage/${appId}`)
  }

  get pageHeading() {
    return $('h1')
  }

  get radioLabels() {
    return $$('.govuk-radios__label')
  }

  get radioInputs() {
    return $$('.govuk-radios__input')
  }

  get regulatorQueryBanner() {
    return $('[data-testid="regulator-query-banner"]')
  }

  get saveAndContinueButton() {
    return $('button=Save and continue')
  }

  get saveAndComeLaterButton() {
    return $('[data-testid="save-come-back-button"]')
  }

  async selectRandomOption() {
    const labels = await this.radioLabels
    const inputs = await this.radioInputs
    const randomIndex = Math.floor(Math.random() * labels.length)
    const label = labels[randomIndex]
    const input = inputs[randomIndex]

    await label.waitForDisplayed()
    await label.scrollIntoView()
    await label.click()

    // The label click occasionally doesn't register in headless Chrome
    // (WebDriver "move target out of bounds" retries can land off-target),
    // leaving no band selected and the subsequent submit failing server-side
    // validation silently. Force the underlying radio if the click missed.
    if (!(await input.isSelected())) {
      await browser.execute((el) => {
        el.checked = true
        el.dispatchEvent(new Event('change', { bubbles: true }))
      }, input)
    }

    return label.getText()
  }

  // Chooses the band by its label, e.g. 'Up to 5,000 tonnes', and returns
  // the label, as selectRandomOption does.
  async selectBand(label) {
    const labels = [...(await this.radioLabels)]
    const inputs = [...(await this.radioInputs)]
    await labels[0]?.waitForDisplayed()
    for (const [index, candidate] of labels.entries()) {
      if ((await candidate.getText()).trim() === label) {
        // GOV.UK radio inputs are visually hidden behind their labels, so
        // the label is clicked, and the radio forced should the click miss
        // (as selectRandomOption does).
        await this.clickReliably(candidate)
        if (!(await inputs[index].isSelected())) {
          await browser.execute((el) => {
            el.checked = true
            el.dispatchEvent(new Event('change', { bubbles: true }))
          }, inputs[index])
        }
        return label
      }
    }
    throw new Error(`No PRN tonnage band reads "${label}"`)
  }

  async saveAndContinue() {
    await this.clickReliably(this.saveAndContinueButton)
  }

  async saveAndComeLater() {
    await this.clickReliably(this.saveAndComeLaterButton)
  }
}

export default new PrnTonnagePage()
