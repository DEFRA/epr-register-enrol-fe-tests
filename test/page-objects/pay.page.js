import { Page } from 'page-objects/page'

// RA-600: after the declaration, a charged in-year change asks how to pay
// (/pay): card through GOV.UK Pay or bank transfer. Returning to pay later
// uses the same page with ?resume=1.
class PayPage extends Page {
  get submittedPanel() {
    return $('[data-testid="submitted-panel"]')
  }

  get references() {
    return $$('[data-testid="reference"]')
  }

  get total() {
    return $('[data-testid="total"]')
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

  // Bank transfer goes to the bank details page. Over the card limit, or for a
  // regulator GOV.UK Pay doesn't serve, there is no choice: Continue goes there.
  async payByBankTransfer() {
    if (await this.payByBankTransferOption.isExisting()) {
      await this.payByBankTransferOption.click()
    }
    await this.continueButton.click()
  }

  async payLater() {
    await this.payLaterButton.click()
  }
}

export default new PayPage()
