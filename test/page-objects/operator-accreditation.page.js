import { $ } from '@wdio/globals'
import { Page } from 'page-objects/page'

class OperatorAccreditationPage extends Page {
  get pageHeading() {
    return $('h1')
  }

  // RA-431: the "Return to Re/Ex service" link. In stub auth (this suite's
  // env), it stays pointed at the local /operator chooser; a real ReEx
  // frontend URL only applies when AUTH_STUB_ENABLED is false, which this
  // e2e stack never runs with.
  get backLink() {
    return $('[data-testid="back-link"]')
  }

  // RA-357: "Start new accreditation application" creates an application, so
  // it is a crumb-carrying POST form rather than an anchor. The submit button
  // keeps the start-new-link testid, so callers that only care about the
  // control being offered are unaffected.
  get startNewLink() {
    return $('[data-testid="start-new-link"]')
  }

  get startNewForm() {
    return $('[data-testid="start-new-form"]')
  }

  async startNewFormAction() {
    await this.startNewForm.waitForExist()
    return this.startNewForm.getAttribute('action')
  }

  async clickStartNew() {
    await this.clickReliably(this.startNewLink)
  }

  get withdrawLink() {
    return $('[data-testid="withdraw-link"]')
  }

  get errorMessage() {
    return $('[data-testid="error-message"]')
  }

  // A seed failure replaces the whole landing page with an error summary
  // ("We were unable to start your application. Please try again."), so its
  // absence has to be asserted rather than inferred from the rest of the page.
  // Returns the message when it is on screen and null when it is not, so a
  // regression fails with the offending copy in the assertion output.
  async seedErrorMessage() {
    return (await this.errorMessage.isExisting())
      ? this.errorMessage.getText()
      : null
  }

  get accreditationYear() {
    return $('[data-testid="accreditation-year"]')
  }

  get applicationStatus() {
    return $('[data-testid="application-status"]')
  }

  get applicationStatusTag() {
    return $('[data-testid="application-status"] [data-testid="status-tag"]')
  }

  get applicationDueDate() {
    return $('[data-testid="application-due-date"]')
  }

  // The accreditation year the rendered application belongs to — the direct
  // on-page check that a restart stays in the same year rather than jumping to
  // the next one.
  get applicationPeriod() {
    return $('[data-testid="application-period"]')
  }

  get firstContinueLink() {
    return $('[data-testid="continue-button"]')
  }

  async clickContinue() {
    await this.clickReliably(this.firstContinueLink)
  }

  // RA-806: opens an application's landing page by URL, for an org the
  // operator page doesn't list. Its GET seeds the year's application, so it
  // waits for the seeded application's Continue button: the seed-error page
  // has none.
  async openLanding(path) {
    await this.open(path)
    await this.firstContinueLink.waitForDisplayed({
      timeoutMsg: `The application landing page ${path} did not seed an application`
    })
  }
}

export default new OperatorAccreditationPage()
