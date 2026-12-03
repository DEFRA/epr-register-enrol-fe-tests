import { Page } from 'page-objects/page'

// RA-492 (f05), RA-717 (Figma "Request"): "In-year change application" — the
// in-progress changes to the registration, with each row's charge and the
// total (AC03/AC04), at {managePath}/change-application (RA-659).
class AccreditationRequestsPage extends Page {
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

  // "Each new overseas reprocessing site … is charged at £328."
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
  // refusal's reason (maxFiles or duplicateFilename).
  errorRequest(orsId, reason) {
    const suffix = reason ? `-${reason}` : ''
    return $(`[data-testid="error-request-${orsId}${suffix}"]`)
  }

  requestRow(orsId) {
    return $(`[data-testid="request-row-${orsId}"]`)
  }

  requestSiteName(orsId) {
    return $(`[data-testid="request-site-name-${orsId}"]`)
  }

  requestType(orsId) {
    return $(`[data-testid="request-type-${orsId}"]`)
  }

  // RA-659: each row's own charge: "-" for one that costs nothing. A new ORS's
  // row is keyed by its item id, as it has no ORS ID yet.
  requestCharge(rowId) {
    return $(`[data-testid="request-charge-${rowId}"]`)
  }

  requestViewLink(orsId) {
    return $(`[data-testid="request-view-${orsId}"]`)
  }

  async addAnotherRequest() {
    await this.clickAndWaitForNextPage(this.addAnotherRequestButton)
  }

  async continue() {
    await this.clickAndWaitForNextPage(this.continueButton)
  }

  // RA-682: an ORS update's Remove, which takes it out of the request.
  async removeRequest(orsId) {
    await this.clickAndWaitForNextPage(
      $(`[data-testid="request-remove-${orsId}"]`)
    )
  }
}

export default new AccreditationRequestsPage()
