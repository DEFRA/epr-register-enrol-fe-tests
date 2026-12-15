import { Page } from 'page-objects/page'

// RA-659: check your answers for a new ORS added to the registration, at
// {managePath}/new-overseas-site/{itemId}/check-your-answers. Rows by id:
// site-name, location, contact-name, contact-email, contact-phone and
// recycling-operations, each with a Change link to its step.
class NewOrsCheckAnswersPage extends Page {
  rowValue(id) {
    return $(`[data-testid="value-${id}"]`)
  }

  // RA-902: the red "Missing information" tag on a row still needed to
  // accredit the site.
  rowMissingTag(id) {
    return $(`[data-testid="missing-${id}"]`)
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

export default new NewOrsCheckAnswersPage()
