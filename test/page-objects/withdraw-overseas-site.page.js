import { Page } from 'page-objects/page'

// RA-676: confirming the withdrawal of an approved ORS from the accreditation,
// at .../manage-overseas-sites/{applicationId}/withdraw/{siteId} (the "Remove
// accredited" design). "Withdraw site from accreditation" adds the withdrawal
// to the in-progress request and opens the requests page; Cancel goes back to
// Manage overseas reprocessing sites.
class WithdrawOverseasSitePage extends Page {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  get backLink() {
    return $('[data-testid="back-link"]')
  }

  // The summary: "Overseas reprocessing site" ("001 Name"), "Address" and,
  // only when the ORS has any, "Interim sites", one line each.
  get siteValue() {
    return $('[data-testid="row-site-value"]')
  }

  get addressValue() {
    return $('[data-testid="row-address-value"]')
  }

  get interimSitesRow() {
    return $('[data-testid="row-interim-sites"]')
  }

  get interimSites() {
    return $$('[data-testid^="withdraw-interim-site-"]')
  }

  interimSite(siteId) {
    return $(`[data-testid="withdraw-interim-site-${siteId}"]`)
  }

  // "If you withdraw this overseas reprocessing site (ORS), you will not be
  // able to issue PERNs for any packaging waste that you export to it."
  get warning() {
    return $('[data-testid="withdraw-warning"]')
  }

  // "What else will happen if you withdraw this ORS"
  get whatElseHeading() {
    return $('[data-testid="withdraw-what-else"]')
  }

  // "will be withdrawn from your {year} accreditation for {material}, along
  // with the {n} interim sites"
  get withdrawnBullet() {
    return $('[data-testid="withdraw-withdrawn"]')
  }

  // "will stay on your registration so that you can still record any packaging
  // waste that you export to it"
  get staysOnRegistration() {
    return $('[data-testid="withdraw-stays"]')
  }

  // "You can apply to add it back to your accreditation at a later date if you
  // need to."
  get addBackLater() {
    return $('[data-testid="withdraw-add-back"]')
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
