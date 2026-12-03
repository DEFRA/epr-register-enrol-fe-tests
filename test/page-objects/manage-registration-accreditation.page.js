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

  // RA-698: "Request updated", shown once after the operator answers a query.
  get successBanner() {
    return $('[data-testid="success-banner"]')
  }

  get backLink() {
    return $('[data-testid="back-link"]')
  }

  // RA-600 (RA-777 AC01): "You still need to pay", while an in-year change
  // application owes a charge. The table below is the way back to it.
  get outstandingPaymentBanner() {
    return $('[data-testid="outstanding-payment-banner"]')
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

  // RA-697, RA-600 (Figma: Returning to pay later): the "In year change
  // applications" section, one row per application with active items, keyed
  // by its request id.
  get changeRequestsHeading() {
    return $('[data-testid="change-requests-heading"]')
  }

  get changeRequestsSummaryTable() {
    return $('[data-testid="change-requests-summary-table"]')
  }

  changeRequestsSummaryRow(requestId) {
    return $(
      `[data-testid="change-requests-summary-row"][data-request-id="${requestId}"]`
    )
  }

  changeRequestsSummaryType(requestId) {
    return this.changeRequestsSummaryRow(requestId).$(
      '[data-testid="change-requests-summary-type"]'
    )
  }

  changeRequestsSummaryCharge(requestId) {
    return this.changeRequestsSummaryRow(requestId).$(
      '[data-testid="change-requests-summary-charge"]'
    )
  }

  changeRequestsSummaryStatus(requestId) {
    return this.changeRequestsSummaryRow(requestId).$(
      '[data-testid="change-requests-summary-status"]'
    )
  }

  changeRequestsSummaryViewLink(requestId) {
    return this.changeRequestsSummaryRow(requestId).$(
      '[data-testid="change-requests-summary-view"]'
    )
  }

  get noActiveChangeRequests() {
    return $('[data-testid="no-active-change-requests"]')
  }

  get viewChangeRequestsLink() {
    return $('[data-testid="view-change-requests-link"]')
  }

  async changeRequestsSummaryRequestIds() {
    const ids = []
    for (const row of [
      ...(await $$('[data-testid="change-requests-summary-row"]'))
    ]) {
      ids.push(await row.getAttribute('data-request-id'))
    }
    return ids
  }

  async openManageOverseasSites() {
    await this.clickAndWaitForNextPage(this.manageOverseasSitesLink)
  }
}

export default new ManageRegistrationAccreditationPage()
