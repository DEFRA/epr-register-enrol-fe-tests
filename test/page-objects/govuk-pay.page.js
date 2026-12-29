import { browser, expect, $ } from '@wdio/globals'

// GOV.UK Pay's own hosted pages (card-payments.service.gov.uk), where the
// frontend sends the operator to pay by card: the card details page, then
// "Confirm your payment". Not the service's own pages, so GOV.UK Pay's ids.
//
// On test, GOV.UK Pay is its sandbox, which takes its documented test cards:
// 4444333322221111 is a Visa that succeeds.

export const SANDBOX_CARD = Object.freeze({
  number: '4444333322221111',
  expiryMonth: '12',
  expiryYear: String((new Date().getUTCFullYear() + 3) % 100).padStart(2, '0'),
  cardholderName: 'Test Operator',
  cvc: '123',
  addressLine1: '1 Test Street',
  city: 'London',
  postcode: 'SW1A 1AA',
  email: 'test.operator@example.com'
})

class GovukPayPage {
  get cardNumber() {
    return $('#card-no')
  }

  get expiryMonth() {
    return $('#expiry-month')
  }

  get expiryYear() {
    return $('#expiry-year')
  }

  get cardholderName() {
    return $('#cardholder-name')
  }

  get cvc() {
    return $('#cvc')
  }

  get addressLine1() {
    return $('#address-line-1')
  }

  get addressCity() {
    return $('#address-city')
  }

  get addressPostcode() {
    return $('#address-postcode')
  }

  get email() {
    return $('#email')
  }

  get continueButton() {
    return $('#submit-card-details')
  }

  get confirmButton() {
    return $('#confirm')
  }

  // The amount GOV.UK Pay shows, e.g. "£328.00".
  get amount() {
    return $('#amount')
  }

  async waitForCardDetails() {
    // The message is built once the wait gives up, so it says where the
    // browser got to rather than where it started.
    try {
      await browser.waitUntil(
        async () => (await browser.getUrl()).includes('/card_details/'),
        { timeout: 60000 }
      )
    } catch {
      throw new Error(
        `Did not reach GOV.UK Pay's card details page (at ${await browser.getUrl()})`
      )
    }
    await this.cardNumber.waitForDisplayed({ timeout: 30000 })
  }

  // Fills in the card details page and continues to "Confirm your payment".
  // Fields GOV.UK Pay leaves off for a service (email, address) are skipped.
  async enterCardDetails(card = SANDBOX_CARD) {
    await this.waitForCardDetails()
    await this.cardNumber.setValue(card.number)
    await this.expiryMonth.setValue(card.expiryMonth)
    await this.expiryYear.setValue(card.expiryYear)
    await this.cardholderName.setValue(card.cardholderName)
    await this.cvc.setValue(card.cvc)
    for (const [field, value] of [
      [this.addressLine1, card.addressLine1],
      [this.addressCity, card.addressCity ?? card.city],
      [this.addressPostcode, card.postcode],
      [this.email, card.email]
    ]) {
      if (await field.isExisting()) {
        await field.setValue(value)
      }
    }
    await this.continueButton.click()
    await this.confirmButton.waitForDisplayed({ timeout: 60000 })
  }

  async confirm() {
    await expect(this.confirmButton).toBeDisplayed()
    await this.confirmButton.click()
  }

  // Card details, then confirm: leaves the browser on its way back to the
  // service's return page.
  async payWithCard(card = SANDBOX_CARD) {
    await this.enterCardDetails(card)
    await this.confirm()
  }
}

export default new GovukPayPage()
