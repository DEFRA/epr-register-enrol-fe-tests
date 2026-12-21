import { waitForAutocomplete } from 'page-objects/accessible-autocomplete'
import { browser, expect } from '@wdio/globals'
import { Key } from 'webdriverio'
import { Page } from 'page-objects/page'

class AddOrsSiteLocationPage extends Page {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  get addressLine1Input() {
    return $('[data-testid="address-line1-input"]')
  }

  get addressLine2Input() {
    return $('[data-testid="address-line2-input"]')
  }

  get townOrCityInput() {
    return $('[data-testid="town-or-city-input"]')
  }

  get countryInput() {
    return $('[data-testid="country-input"]')
  }

  get coordinatesInput() {
    return $('[data-testid="coordinates-input"]')
  }

  // RA-492: the in-year add-to-accreditation location step reuses this page's
  // inputs, but shows a value already recorded on the ORS as locked text in
  // place of its input.
  get lockedCountry() {
    return $('[data-testid="locked-country"]')
  }

  get lockedCoordinates() {
    return $('[data-testid="locked-coordinates"]')
  }

  get countryError() {
    return $('label[for="country"] + .govuk-error-message')
  }

  get errorSummary() {
    return $('[data-testid="error-summary"]')
  }

  get backLink() {
    return $('[data-testid="back-link"]')
  }

  get cancelLink() {
    return $('[data-testid="cancel-link"]')
  }

  get continueButton() {
    return $('[data-testid="continue-button"]')
  }

  async enterLocation({
    addressLine1,
    addressLine2,
    townOrCity,
    country,
    coordinates
  }) {
    await this.addressLine1Input.waitForDisplayed()
    await this.addressLine1Input.setValue(addressLine1)
    if (addressLine2) {
      await this.addressLine2Input.setValue(addressLine2)
    }
    await this.townOrCityInput.setValue(townOrCity)
    // Cleared as a user would first: a Change link or replay finds the box
    // already holding a country, and setValue's clear goes unseen by the
    // autocomplete (RA-916 refuses the resulting e.g. GermanyGermany).
    await this.pasteCountry(country)
    if (coordinates) {
      await this.coordinatesInput.setValue(coordinates)
    }
  }

  // The country the enhanced country field shows once it has loaded, i.e. the
  // option the page selected. RA-916: a carried-over spelling (Türkiye) shows
  // as its list name (Turkey); a name the list lacks (Hong Kong) is added to
  // it and shown.
  async selectedCountry() {
    await waitForAutocomplete(this.countryInput, { label: 'Country' })
    return this.countryInput.getValue()
  }

  // Replaces the country already shown, by picking it from the suggestions.
  async chooseCountry(country) {
    await waitForAutocomplete(this.countryInput, { label: 'Country' })
    // setValue's clear goes unseen by the autocomplete, which then searches
    // for the old and new names run together, so clear it as a user would.
    await this.countryInput.click()
    await browser.keys([Key.Ctrl, 'a'])
    await browser.keys(Key.Backspace)
    await this.countryInput.addValue(country)
    const option = $('#country__listbox').$(`li=${country}`)
    await option.waitForDisplayed()
    await option.click()
    await expect($('select[name="country"]')).toHaveValue(country)
  }

  // Puts country in the box as a paste would: clears it as a user would, types
  // it without picking a suggestion, and blurs it. RA-916: a name the list
  // lacks must then be refused, not saved as the country picked before.
  async pasteCountry(country) {
    await waitForAutocomplete(this.countryInput, { label: 'Country' })
    await this.countryInput.click()
    await browser.keys([Key.Ctrl, 'a'])
    await browser.keys(Key.Backspace)
    await this.countryInput.addValue(country)
    await browser.execute((el) => el.blur(), await this.countryInput)
    await expect(this.countryInput).toHaveValue(country)
  }

  async continue() {
    await this.clickReliably(this.continueButton)
  }
}

export default new AddOrsSiteLocationPage()
