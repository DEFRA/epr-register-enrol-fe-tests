import { Page } from 'page-objects/page'
import { withInterimSiteDisclosure } from 'page-objects/interim-site-disclosure.mixin'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'

// RA-425: the "Manage overseas reprocessing sites" page for an exporter's
// current accreditation (or, since RA-697, its registration only). RA-814:
// one table of every ORS - ORS, Status and Actions - ordered by ORS ID,
// ten to a page. Each row is tagged Approved (on the accreditation) or
// Registered, and carries the shared, read-only "Interim sites (n)"
// disclosure when the ORS has interim sites.
//
// The row selectors take the ORS's own site id, so a spec reads only the
// sites it knows about.
//
// Paging: no org the specs use reaches a second page. The seeds give org
// 50018 four ORSs, 50019 six (one never registered, so not listed) and 50021
// four, and no spec adds an ORS to any of them: they only move registered
// sites onto the accreditation. So their sites are all on page 1, and paging
// is covered by the frontend's page tests instead. Org 50044 has 174 ORSs
// (RA-934), so a spec reading one past ORS 010 finds its page with goToSite.
//
// RA-492 adds the in-year change request to it: an "Add to accreditation"
// button on each registered site not yet in a request, and banners for the
// in-progress and submitted requests. RA-876: each row shows only its ORS's
// own status, and a site a change holds has one action, by where the change
// stands: "View change application" (viewRequestLink) to the draft
// submission page for the draft, "View and pay" (payRequestLink) for a
// submission still to pay for, or "View change application" to the In-year
// change applications list filtered to its reference.
class ManageOverseasSitesPage extends withInterimSiteDisclosure(Page) {
  get backLink() {
    return $('[data-testid="back-link"]')
  }

  get returnToHomeLink() {
    return $('[data-testid="return-to-home-link"]')
  }

  get intro() {
    return $('[data-testid="overseas-sites-intro"]')
  }

  get table() {
    return $('[data-testid="overseas-sites-table"]')
  }

  // "Showing {start}-{end} of {total}", above the table.
  get countLine() {
    return $('[data-testid="overseas-sites-count"]')
  }

  get pagination() {
    return $('[data-testid="overseas-sites-pagination"]')
  }

  // Shown instead of the table when the operator has no ORSs at all.
  get emptyMessage() {
    return $('[data-testid="overseas-sites-empty"]')
  }

  // RA-814 replaced the Approved and Registered tabs with the one table, so
  // any GOV.UK tabs on the page would mean they are back.
  get anyTabs() {
    return $('.govuk-tabs')
  }

  // The visible text of each element, in page order.
  async texts(elements) {
    const texts = []
    for (const element of [...(await elements)]) {
      texts.push(await element.getText())
    }
    return texts
  }

  async columnHeadings() {
    return this.texts(this.table.$$('thead th'))
  }

  siteRow(siteId) {
    return $(`[data-testid="site-row-${siteId}"]`)
  }

  siteOrsId(siteId) {
    return $(`[data-testid="site-orsid-${siteId}"]`)
  }

  siteName(siteId) {
    return $(`[data-testid="site-name-${siteId}"]`)
  }

  siteAddress(siteId) {
    return $(`[data-testid="site-address-${siteId}"]`)
  }

  // "Approved" (green) or "Registered" (grey), whatever change holds the ORS
  // (RA-876).
  orsStatusTag(siteId) {
    return $(`[data-testid="ors-status-tag-${siteId}"]`)
  }

  // "-": a new ORS is neither Approved nor Registered until granted.
  orsStatusEmpty(siteId) {
    return $(`[data-testid="ors-status-empty-${siteId}"]`)
  }

  // The ORS's own tag (orsStatusTag), or "-" (orsStatusEmpty).
  siteStatusCell(siteId) {
    return $(`[data-testid="site-status-${siteId}"]`)
  }

  siteActionsCell(siteId) {
    return $(`[data-testid="site-actions-${siteId}"]`)
  }

  get nextPageLink() {
    return this.pagination.$('.govuk-pagination__next a')
  }

  // Follows Next from this page until the site's row is on the page.
  async goToSite(siteId) {
    while (!(await this.siteRow(siteId).isExisting())) {
      if (!(await this.nextPageLink.isExisting())) {
        throw new Error(`No page lists site ${siteId}`)
      }
      await this.clickAndWaitForNextPage(this.nextPageLink)
    }
  }

  // The site id of the row on this page whose site name includes `name`, or
  // undefined when there is none: for a spec that knows a site only by name,
  // such as one the run itself added.
  async siteIdNamed(name) {
    const prefix = 'site-name-'
    for (const cell of [...(await $$(`[data-testid^="${prefix}"]`))]) {
      if ((await cell.getText()).includes(name)) {
        return Number(
          (await cell.getAttribute('data-testid')).slice(prefix.length)
        )
      }
    }
    return undefined
  }

  // The ORS ids of the rows on this page, in page order. Read from each row's
  // own ORS id cell, so interim sites are never counted.
  async rowOrsIds() {
    return this.texts(this.table.$$('[data-testid^="site-orsid-"]'))
  }

  // The visible text of every link and button in the page's main content,
  // to check that no control the page must not offer has crept in.
  async controlTexts() {
    return this.texts($$('main a, main button'))
  }

  // RA-492 (f12): shown while the in-progress request has sites in it.
  // RA-876 (Figma): "In-year change application", "There’s currently a
  // change application ready to submit." and "View change application".
  get requestsBanner() {
    return $('[data-testid="requests-banner"]')
  }

  get viewRequestsLink() {
    return $('[data-testid="view-requests-link"]')
  }

  // RA-492 AC09: shown once a request is Submitted and awaiting the
  // regulator, unless the requests banner shows.
  get pendingChangeBanner() {
    return $('[data-testid="pending-change-banner"]')
  }

  // RA-876 removed the change's own tag (Draft or Submitted) from the Status
  // cell, so any such tag would mean it is back.
  get anyChangeStatusTag() {
    return $('[data-testid^="site-status-tag-"]')
  }

  // A link-styled button in a POST form: it adds the registered site to the
  // in-progress request and redirects to that site's add-to-accreditation
  // summary.
  addToAccreditationButton(siteId) {
    return $(`[data-testid="add-to-accreditation-${siteId}"]`)
  }

  // RA-697: a registration-only exporter has none on any site.
  get anyAddToAccreditationButton() {
    return $('[data-testid^="add-to-accreditation-"]')
  }

  // RA-876: "View change application", on a site in the draft (to the draft
  // submission page) or in a paid submission (to the In-year change
  // applications list filtered to its reference).
  viewRequestLink(siteId) {
    return $(`[data-testid="view-request-${siteId}"]`)
  }

  // RA-876: "View and pay", on a site whose submitted application still owes
  // its charge, to RA-600's application page, whose Cancel and Back return
  // here.
  payRequestLink(siteId) {
    return $(`[data-testid="pay-request-${siteId}"]`)
  }

  // RA-659: "Add a new overseas reprocessing site", above the table.
  get addNewSiteButton() {
    return $('[data-testid="add-new-site-top"]')
  }

  // RA-659: a new ORS's row is keyed by its change request item, as it has no
  // site id (nor an ORS ID until it is submitted).
  newSiteRowId(itemId) {
    return `new-${itemId}`
  }

  // RA-682: an approved ORS's Change link, to its details page.
  changeSiteLink(siteId) {
    return $(`[data-testid="change-site-${siteId}"]`)
  }

  // RA-676: an approved ORS's red Withdraw link, to its confirmation page. An
  // ORS with an active item has none.
  withdrawSiteLink(siteId) {
    return $(`[data-testid="withdraw-site-${siteId}"]`)
  }

  async withdrawSite(siteId) {
    await this.clickAndWaitForNextPage(this.withdrawSiteLink(siteId))
  }

  // A site already in the draft shows "View change application" instead,
  // which goes to the change application, where its own View opens its
  // details page.
  async changeSite(siteId) {
    const change = this.changeSiteLink(siteId)
    const view = $(`[data-testid="view-request-${siteId}"]`)
    await browser.waitUntil(
      async () => (await change.isExisting()) || (await view.isExisting()),
      { timeoutMsg: `Approved site ${siteId} has neither Change nor View` }
    )
    if (await change.isExisting()) {
      await this.clickAndWaitForNextPage(change)
      return
    }
    const orsId = (await this.siteOrsId(siteId).getText()).trim()
    await this.clickAndWaitForNextPage(view)
    await AccreditationRequestsPage.clickAndWaitForNextPage(
      AccreditationRequestsPage.requestViewLink(orsId)
    )
  }

  async addToAccreditation(siteId) {
    await this.clickAndWaitForNextPage(this.addToAccreditationButton(siteId))
  }

  async viewRequests() {
    await this.clickAndWaitForNextPage(this.viewRequestsLink)
  }

  async goBack() {
    await this.clickAndWaitForNextPage(this.backLink)
  }
}

export default new ManageOverseasSitesPage()
