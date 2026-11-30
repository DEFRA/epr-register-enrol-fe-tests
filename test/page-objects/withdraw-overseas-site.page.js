import { Page } from 'page-objects/page'

// RA-676: confirming the withdrawal of an approved ORS from the accreditation,
// at .../manage-overseas-sites/{applicationId}/withdraw/{siteId}. "Withdraw
// site" adds the withdrawal to the in-progress request and opens the requests
// page; Cancel goes back to Manage overseas reprocessing sites.
class WithdrawOverseasSitePage extends Page {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  get backLink() {
    return $('[data-testid="back-link"]')
  }

  // "Loads sent to this site after the withdrawal is approved will not be
  // eligible for PERNs."
  get warning() {
    return $('[data-testid="withdraw-warning"]')
  }

  // "These interim sites will also be withdrawn:", with a list, only when the
  // ORS has interim sites.
  get interimIntro() {
    return $('[data-testid="withdraw-interim-intro"]')
  }

  get interimSites() {
    return $$('[data-testid^="withdraw-interim-site-"]')
  }

  interimSite(siteId) {
    return $(`[data-testid="withdraw-interim-site-${siteId}"]`)
  }

  // "The site will stay on your registration. Your regulator must approve the
  // withdrawal."
  get staysOnRegistration() {
    return $('[data-testid="withdraw-stays"]')
  }

  get withdrawButton() {
    return $('[data-testid="withdraw-button"]')
  }

  get cancelLink() {
    return $('[data-testid="cancel-link"]')
  }

  async withdraw() {
    await this.clickAndWaitForNextPage(this.withdrawButton)
  }

  async cancel() {
    await this.clickAndWaitForNextPage(this.cancelLink)
  }
}

export default new WithdrawOverseasSitePage()
