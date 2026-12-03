import { Page } from 'page-objects/page'

// RA-659: check your answers for a new ORS added to the registration, at
// {managePath}/new-overseas-site/{itemId}/check-your-answers. Rows by id:
// site-name, location, contact-name, contact-email, contact-phone,
// recycling-operations, basel-codes, repatriated-loads and (Steel and
// Aluminium) conditions-of-export, each with a Change link to its step. Its
// interim sites use the ORS update page's testids (UpdateOverseasSitePage).
class NewOrsCheckAnswersPage extends Page {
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

export default new NewOrsCheckAnswersPage()
