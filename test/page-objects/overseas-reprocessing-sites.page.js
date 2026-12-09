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

  // RA-667: "Remove". The backend deletes a never-approved interim site and
  // soft-removes a previously approved one, which stays listed with "Add" -
  // see restoreInterimSite below. No confirmation step,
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

  restoreInterimSiteButton(interimSiteId) {
    return $(`[data-testid="restore-button-interim-site-${interimSiteId}"]`)
  }

  // RA-667 "Add": a removed previously approved interim site keeps its row,
  // which offers Add in place of Change | Remove. The backend clears removedAt
  // and touches nothing else, so the site keeps its siteId and siteNumber.
  async restoreInterimSite(siteId, interimSiteId) {
    await this.openInterimSiteDisclosure(siteId)
    const button = this.restoreInterimSiteButton(interimSiteId)
    await button.waitForDisplayed()
    await button.scrollIntoView()
    await button.click()
  }
}

export default new OverseasReprocessingSitesPage()
