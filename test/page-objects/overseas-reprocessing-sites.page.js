import { browser } from '@wdio/globals'
import { Page } from 'page-objects/page'
import { withInterimSiteDisclosure } from 'page-objects/interim-site-disclosure.mixin'

class OverseasReprocessingSitesPage extends withInterimSiteDisclosure(Page) {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  // The button appears twice: under the page heading (always rendered) and
  // above Continue (only when the application has sites). Callers that just
  // need to start adding a site use the top one, which exists even on an
  // application with no sites yet.
  get addNewOrsButton() {
    return $('[data-testid="add-new-ors-button-top"]')
  }

  get addNewOrsButtonBottom() {
    return $('[data-testid="add-new-ors-button"]')
  }

  // The "Approved" section's heading ("Accredited" before RA-814).
  get approvedHeading() {
    return $('[data-testid="approved-heading"]')
  }

  get registeredHeading() {
    return $('[data-testid="registered-heading"]')
  }

  get successBanner() {
    return $('[data-testid="ors-success-banner"]')
  }

  get interimSiteSuccessBanner() {
    return $('[data-testid="interim-site-success-banner"]')
  }

  get promoteSuccessBanner() {
    return $('[data-testid="ors-promote-success-banner"]')
  }

  // RA-470: shown after the "Change" wizard replay submits an update (PATCH)
  // against an existing site, mirroring promoteSuccessBanner above.
  get editSuccessBanner() {
    return $('[data-testid="ors-edit-success-banner"]')
  }

  get continueButton() {
    return $('[data-testid="continue-button"]')
  }

  get saveAndComeLaterButton() {
    return $('[data-testid="save-come-back-button"]')
  }

  async continue() {
    await this.clickReliably(this.continueButton)
  }

  async saveAndComeLater() {
    await this.clickReliably(this.saveAndComeLaterButton)
  }

  // RA-597: a site in the application that is missing required details is
  // tagged "Incomplete", and the list will not continue while any is.
  get errorSummary() {
    return $('[data-testid="error-summary"]')
  }

  get incompleteSiteErrors() {
    return $$('[data-testid^="incomplete-site-error-"]')
  }

  incompleteTag(siteId, prefix = 'accredited-site') {
    return $(`[data-testid="${prefix}-incomplete-${siteId}"]`)
  }

  // Every site tagged Incomplete, in whichever section it is listed. Each
  // tag's test id is "<section prefix>-incomplete-<site id>".
  get incompleteTags() {
    return $$('[data-testid*="-incomplete-"]')
  }

  // The Change link on a site's row, which opens it in the add-overseas-site
  // wizard's check-your-answers page.
  siteEditLink(prefix, siteId) {
    return $(`[data-testid="${prefix}-row-${siteId}"] a[href*="/edit/"]`)
  }

  // Opens any site on the list, whichever section it is in, on the
  // add-overseas-site wizard's check-your-answers page.
  async editSite(siteId) {
    const link = $(`a[href$="/edit/${siteId}"]`)
    await link.waitForDisplayed()
    await link.scrollIntoView()
    await link.click()
  }

  removeAccreditedButton(siteId) {
    return $(`[data-testid="remove-button-accredited-${siteId}"]`)
  }

  async removeFromAccreditation(siteId) {
    const button = this.removeAccreditedButton(siteId)
    await button.waitForDisplayed()
    await button.scrollIntoView()
    await button.click()
  }

  addToAccreditationButton(siteId) {
    return $(`[data-testid="add-button-registered-${siteId}"]`)
  }

  async addToAccreditation(siteId) {
    const button = this.addToAccreditationButton(siteId)
    await button.waitForDisplayed()
    await button.scrollIntoView()
    await button.click()
  }

  newSiteRow(siteId) {
    return $(`[data-testid="new-site-row-${siteId}"]`)
  }

  // RA-470: the "Change" link next to Remove from accreditation on an
  // already-accredited site row — navigates to
  // .../select-overseas-sites/{applicationId}/edit/{siteId}, which replays
  // the add-overseas-site wizard pre-seeded with this site's existing data.
  editAccreditedButton(siteId) {
    return $(`[data-testid="edit-button-accredited-${siteId}"]`)
  }

  removeNewSiteButton(siteId) {
    return $(`[data-testid="remove-button-new-${siteId}"]`)
  }

  async removeNewSite(siteId) {
    const button = this.removeNewSiteButton(siteId)
    await button.waitForDisplayed()
    await button.scrollIntoView()
    await button.click()
  }

  // RA-470: the "Change" link on a New sites row — navigates to
  // .../select-overseas-sites/{applicationId}/edit/{siteId}, which replays
  // the add-overseas-site wizard pre-seeded with this site's existing data.
  editNewSiteButton(siteId) {
    return $(`[data-testid="edit-button-new-${siteId}"]`)
  }

  async editNewSite(siteId) {
    const link = this.editNewSiteButton(siteId)
    await link.waitForDisplayed()
    await link.scrollIntoView()
    await link.click()
  }

  // RA-486, reworked by RA-603: interim sites are visible, changeable and
  // withdrawable directly from this page, nested under their linked ORS row
  // across all four site sections (accredited, registered, newSites,
  // registeredSitesAdded). The rows and their "Interim sites (n)"
  // disclosure come from withInterimSiteDisclosure, shared with the read-only
  // manage/overseas-sites page.
  //
  // Every interim selector below takes the INTERIM site's own id, not its
  // parent ORS's. An ORS can hold several now, so the parent no longer
  // identifies one; ids are unique application-wide (the backend allocates ORS
  // and interim ids from one sequence), so the interim id alone is enough.
  changeInterimSiteButton(interimSiteId) {
    return $(`[data-testid="change-interim-site-${interimSiteId}"]`)
  }

  // Opens the add-interim-site wizard's check-your-answers page pre-filled from
  // the existing interim site (RA-632), via
  // .../select-overseas-sites/{applicationId}/interim-site/edit/{interimSiteId}.
  // RA-603: its CYA submit PATCHes that one interim site through its own
  // endpoint rather than rewriting the whole site list.
  async changeInterimSite(interimSiteId) {
    const link = this.changeInterimSiteButton(interimSiteId)
    await link.waitForDisplayed()
    await link.scrollIntoView()
    await link.click()
  }

  removeInterimSiteButton(interimSiteId) {
    return $(`[data-testid="remove-button-interim-site-${interimSiteId}"]`)
  }

  // RA-897: "Withdraw from application". The backend keeps every removed
  // interim site, which moves to the "Withdrawn interim sites" list - see
  // restoreInterimSite below. No confirmation step,
  // matching removeAccredited/removeNewSite above.
  async removeInterimSite(interimSiteId) {
    const button = this.removeInterimSiteButton(interimSiteId)
    await button.waitForDisplayed()
    await button.scrollIntoView()
    await button.click()
  }

  // RA-603 AC01: adds a SECOND (or third) interim site to an ORS that already
  // has one. Lives inside the interim-sites disclosure, so open that first.
  addInterimSiteLink(siteId) {
    return $(`[data-testid="add-interim-site-${siteId}"]`)
  }

  async addAnotherInterimSite(siteId) {
    await this.openInterimSiteDisclosure(siteId)
    const link = this.addInterimSiteLink(siteId)
    await link.waitForDisplayed()
    await link.scrollIntoView()
    await link.click()
  }

  // RA-897: withdrawn interim sites sit in their own "Withdrawn interim sites
  // (n)" govuk-details under the ORS, apart from the active "Interim sites (n)"
  // one. These selectors take the PARENT ORS's id; the row selectors take the
  // interim site's own id. The disclosure only exists once something has been
  // withdrawn.
  withdrawnInterimSiteDisclosure(siteId) {
    return $(`[data-testid="withdrawn-interim-sites-disclosure-${siteId}"]`)
  }

  withdrawnInterimSiteDisclosureSummary(siteId) {
    return $(
      `[data-testid="withdrawn-interim-sites-disclosure-summary-${siteId}"]`
    )
  }

  withdrawnInterimSiteRow(interimSiteId) {
    return $(`[data-testid="withdrawn-interim-site-row-${interimSiteId}"]`)
  }

  // Idempotent, like openInterimSiteDisclosure: the <details> re-renders
  // collapsed after every POST.
  async openWithdrawnInterimSiteDisclosure(siteId) {
    const details = this.withdrawnInterimSiteDisclosure(siteId)
    await details.waitForExist()
    await details.scrollIntoView()

    if (!(await details.getProperty('open'))) {
      await this.withdrawnInterimSiteDisclosureSummary(siteId).click()
    }

    await browser.waitUntil(() => details.getProperty('open'), {
      timeoutMsg: `Withdrawn interim sites disclosure for site ${siteId} did not open`
    })
  }

  restoreInterimSiteButton(interimSiteId) {
    return $(`[data-testid="restore-button-interim-site-${interimSiteId}"]`)
  }

  // RA-897 "Add to application": a withdrawn interim site is offered back from
  // the "Withdrawn interim sites" list. The backend clears removedAt and
  // touches nothing else, so the site keeps its siteId and siteNumber.
  async restoreInterimSite(siteId, interimSiteId) {
    await this.openWithdrawnInterimSiteDisclosure(siteId)
    const button = this.restoreInterimSiteButton(interimSiteId)
    await button.waitForDisplayed()
    await button.scrollIntoView()
    await button.click()
  }
}

export default new OverseasReprocessingSitesPage()
