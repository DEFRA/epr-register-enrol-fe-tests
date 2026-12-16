import { Page } from 'page-objects/page'

// RA-425: "Manage registration and accreditation", the first /manage
// page. Re/Ex's material page links to it.
class ManageRegistrationAccreditationPage extends Page {
  get applicationStatusTag() {
    return $('[data-testid="application-status-tag"]')
  }

  // RA-697: a registration-only operator sees the registration's status
  // instead of the application's.
  get registrationStatusTag() {
    return $('[data-testid="registration-status-tag"]')
  }

  get accreditationNumber() {
    return $('[data-testid="accreditation-number"]')
  }

  get registrationNumber() {
    return $('[data-testid="registration-number"]')
  }

  get expiryDate() {
    return $('[data-testid="expiry-date"]')
  }

  get manageAccreditationCard() {
    return $('[data-testid="task-card-manage-accreditation"]')
  }

  get upgradeTonnageLink() {
    return $('[data-testid="upgrade-tonnage-link"]')
  }

  // Exporters only.
  get manageOverseasSitesCard() {
    return $('[data-testid="task-card-manage-overseas-sites"]')
  }

  get manageOverseasSitesLink() {
    return $('[data-testid="manage-overseas-sites-link"]')
  }

  // RA-698: "Application updated", shown once after the operator answers a query.
  get successBanner() {
    return $('[data-testid="success-banner"]')
  }

  get backLink() {
    return $('[data-testid="back-link"]')
  }

  // RA-765: the "Important" notification banner offering the accreditation
  // year the operator can apply for. Absent when there is no year to offer.
  get applyBanner() {
    return $('[data-testid="apply-banner"]')
  }

  get applyBannerTitle() {
    return $('[data-testid="apply-banner-title"]')
  }

  get applyBannerHeading() {
    return $('[data-testid="apply-banner-heading"]')
  }

  get applyBannerBody() {
    return $('[data-testid="apply-banner-body"]')
  }

  // "Start your {year} application": the apply page, by organisation and
  // registration number.
  get applyBannerLink() {
    return $('[data-testid="apply-banner-link"]')
  }

  async openApplyBannerLink() {
    await this.clickAndWaitForNextPage(this.applyBannerLink)
  }

  // RA-697: the "In-year change applications" section. RA-875: one row per
  // thing to act on, keyed "draft", "submission-{requestId}" (unpaid) or
  // "query-{itemId}" (a queried ORS), in that order.
  get changeRequestsHeading() {
    return $('[data-testid="change-requests-heading"]')
  }

  get changeRequestsTable() {
    return $('[data-testid="change-requests-table"]')
  }

  changeRequestsApplication(key) {
    return $(`[data-testid="change-requests-application-${key}"]`)
  }

  changeRequestsType(key) {
    return $(`[data-testid="change-requests-type-${key}"]`)
  }

  changeRequestsCharge(key) {
    return $(`[data-testid="change-requests-charge-${key}"]`)
  }

  changeRequestsStatus(key) {
    return $(`[data-testid="change-requests-status-${key}"]`)
  }

  // Continue (draft), View and pay (unpaid) or View (queried).
  changeRequestsAction(key) {
    return $(`[data-testid="change-requests-action-${key}"]`)
  }

  get noActiveChangeRequests() {
    return $('[data-testid="no-active-change-requests"]')
  }

  // "View all in-year change applications", always shown.
  get viewChangeRequestsLink() {
    return $('[data-testid="view-change-requests-link"]')
  }

  async changeRequestsRowKeys() {
    const keys = []
    for (const row of [
      ...(await $$('[data-testid^="change-requests-row-"]'))
    ]) {
      const testId = await row.getAttribute('data-testid')
      keys.push(testId.slice('change-requests-row-'.length))
    }
    return keys
  }

  // RA-497: the link reads the accreditation's tonnage band upgrade state and
  // goes on to the band, top band, review, pay or change requests page.
  async openUpgradeTonnage() {
    await this.clickAndWaitForNextPage(this.upgradeTonnageLink)
  }

  async openManageOverseasSites() {
    await this.clickAndWaitForNextPage(this.manageOverseasSitesLink)
  }
}

export default new ManageRegistrationAccreditationPage()
