import { Page } from 'page-objects/page'

// RA-492 (f05), RA-717 (Figma "Request"): "In-year change application" — the
// in-progress changes to the registration, with each row's charge and the
// total (AC03/AC04), at {managePath}/change-application (RA-659).
class AccreditationRequestsPage extends Page {
  open(managePath) {
    return super.open(`${managePath}/change-application`)
  }

  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  get requestsTable() {
    return $('[data-testid="requests-table"]')
  }

  get requestRows() {
    return $$('[data-testid^="request-row-"]')
  }

  get noRequests() {
    return $('[data-testid="no-requests"]')
  }

  get chargeInset() {
    return $('[data-testid="charge-inset"]')
  }

  // "Each new overseas reprocessing site … is charged at £328.00."
  get chargeEach() {
    return $('[data-testid="charge-each"]')
  }

  // The application's one status tag, above the table.
  get status() {
    return $('[data-testid="request-status"]')
  }

  get chargeTotal() {
    return $('[data-testid="charge-total"]')
  }

  get addAnotherRequestButton() {
    return $('[data-testid="add-another-request"]')
  }

  get continueButton() {
    return $('[data-testid="continue-button"]')
  }

  get cancelLink() {
    return $('[data-testid="cancel-link"]')
  }

  // The error summary's entry for a site, linking to its summary: incomplete
  // with no reason, or 3bb.49 refused at submit for its BES files with the
  // refusal's reason (maxFiles or duplicateFilename). Rows here and below are
  // keyed by ORS ID, or (RA-659) a new ORS's by its item id.
  errorRequest(rowId, reason) {
    const suffix = reason ? `-${reason}` : ''
    return $(`[data-testid="error-request-${rowId}${suffix}"]`)
  }

  requestRow(rowId) {
    return $(`[data-testid="request-row-${rowId}"]`)
  }

  requestSiteName(rowId) {
    return $(`[data-testid="request-site-name-${rowId}"]`)
  }

  requestType(rowId) {
    return $(`[data-testid="request-type-${rowId}"]`)
  }

  // RA-659: each row's own charge: "-" for one that costs nothing. A new ORS's
  // row is keyed by its item id, as it has no ORS ID yet.
  requestCharge(rowId) {
    return $(`[data-testid="request-charge-${rowId}"]`)
  }

  requestViewLink(rowId) {
    return $(`[data-testid="request-view-${rowId}"]`)
  }

  async addAnotherRequest() {
    await this.clickAndWaitForNextPage(this.addAnotherRequestButton)
  }

  async continue() {
    await this.clickAndWaitForNextPage(this.continueButton)
  }

  // RA-682, RA-875: every item's red Remove, which takes it out of the
  // request and stays on this page.
  requestRemoveButton(rowId) {
    return $(`[data-testid="request-remove-${rowId}"]`)
  }

  async removeRequest(rowId) {
    await this.clickAndWaitForNextPage(this.requestRemoveButton(rowId))
  }
}

export default new AccreditationRequestsPage()
