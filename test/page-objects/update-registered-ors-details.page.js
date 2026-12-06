import { Page } from 'page-objects/page'

// RA-683: a registered ORS's details page, at
// {managePath}/update-registered-ors/{orsId}. The header has the location,
// Site ID and Date added; the rows by id are site-name, location,
// contact-name, contact-email, contact-phone and recycling-operations, each
// with a Change link to its question page.
class UpdateRegisteredOrsDetailsPage extends Page {
  headerValue(id) {
    return $(`[data-testid="header-value-${id}"]`)
  }

  rowValue(id) {
    return $(`[data-testid="value-${id}"]`)
  }

  changeLink(id) {
    return $(`[data-testid="change-${id}"]`)
  }

  get continueButton() {
    return $('[data-testid="continue-button"]')
  }

  async change(id) {
    await this.clickAndWaitForNextPage(this.changeLink(id))
  }

  async continue() {
    await this.clickAndWaitForNextPage(this.continueButton)
  }
}

export default new UpdateRegisteredOrsDetailsPage()
