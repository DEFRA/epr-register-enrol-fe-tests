import { expect } from '@wdio/globals'
import { Page } from 'page-objects/page'
import { withTonnageCharges } from 'page-objects/tonnage-charges.mixin'

// The two ways /pay can ask how to pay. Under the card limit, for a regulator
// GOV.UK Pay serves, the operator chooses card or bank transfer; over the
// limit there is no choice, only the card-not-available message, and Continue
// goes to the bank details. RA-932: returning to pay (?resume=1) for a
// regulator that takes no card payments (SEPA, NIEA) skips /pay and goes
// straight to the bank details.
export const PAYMENT_OPTIONS = Object.freeze({
  cardOrBankTransfer: 'card-or-bank-transfer',
  bankTransferOnly: 'bank-transfer-only'
})

// RA-600: after the declaration, a charged in-year change asks how to pay
// (/pay): card through GOV.UK Pay or bank transfer. Returning to pay later
// uses the same page with ?resume=1, unless the regulator takes no card
// payments, when it goes straight to bank transfer (RA-932). RA-497: a
// tonnage band upgrade's charges card (withTonnageCharges); other in-year
// changes show only its total.
class PayPage extends withTonnageCharges(Page) {
  get submittedPanel() {
    return $('[data-testid="submitted-panel"]')
  }

  get references() {
    return $$('[data-testid="reference"]')
  }

  // Returning to pay (?resume=1): "How would you like to pay?" is the page's
  // heading (RA-932: never seen when the regulator takes no card payments, as
  // the operator goes straight to bank transfer). Straight after submit the
  // submitted panel heads the page instead.
  get howToPayHeading() {
    return $('[data-testid="page-heading"]')
  }

  get payByCard() {
    return $('[data-testid="pay-by-card"]')
  }

  get payByBankTransferOption() {
    return $('[data-testid="pay-by-bank-transfer"]')
  }

  get cardNotAvailable() {
    return $('[data-testid="card-not-available"]')
  }

  get continueButton() {
    return $('[data-testid="continue-button"]')
  }

  get payLaterButton() {
    return $('[data-testid="pay-later-button"]')
  }

  // Asserts the page offers what the scenario expects (PAYMENT_OPTIONS), so a
  // missing radio, or a choice where there should be none, fails the spec.
  async expectPaymentOptions(options) {
    if (options === PAYMENT_OPTIONS.cardOrBankTransfer) {
      await expect(this.payByCard).toBeExisting()
      await expect(this.payByBankTransferOption).toBeExisting()
      await expect(this.cardNotAvailable).not.toBeExisting()
    } else if (options === PAYMENT_OPTIONS.bankTransferOnly) {
      await expect(this.payByCard).not.toBeExisting()
      await expect(this.payByBankTransferOption).not.toBeExisting()
      await expect(this.cardNotAvailable).toBeDisplayed()
    } else {
      throw new Error(`Unknown payment options: ${options}`)
    }
  }

  // Bank transfer goes to the bank details page: by choosing it when card is
  // offered too, or straight through Continue when it is the only way.
  async payByBankTransfer(options) {
    await this.expectPaymentOptions(options)
    if (options === PAYMENT_OPTIONS.cardOrBankTransfer) {
      await this.payByBankTransferOption.click()
    }
    await this.continueButton.click()
  }

  async payLater() {
    await this.payLaterButton.click()
  }
}

export default new PayPage()
