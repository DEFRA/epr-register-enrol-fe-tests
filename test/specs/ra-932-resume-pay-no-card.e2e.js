import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import PayPage from 'page-objects/pay.page'
import InYearChangeApplicationPage from 'page-objects/in-year-change-application.page'
import InYearBankTransferPage from 'page-objects/in-year-bank-transfer.page'
import {
  addSiteToChangeRequest,
  getAccreditationChanges
} from '../helpers/case-management.js'
import {
  DOCKER_ONLY_TAG,
  skipDockerOnlyOnDeployedEnvironment
} from '../helpers/docker-only.js'
import { clearSandboxChangeRequests } from '../helpers/sandbox-mongo.js'
import { readSeededYear } from '../helpers/seeded-year.js'
import { waitForPath } from '../helpers/wait-for-url.js'
import {
  ORGANISATION_ID,
  ORGANISATION_NAME,
  MATERIAL,
  MANAGE_PATH,
  registeredSiteIds,
  accreditationApplicationId
} from '../fixtures/resume-pay-scotland-org.js'

// RA-932: an operator whose regulator takes no card payments (here SEPA) who
// comes back to pay an in-year change has nothing to choose, so "Pay
// application charge" goes straight to the bank transfer page, with no "How
// would you like to pay?" page. Its Back link then goes to the application
// page, as the resumed choice would only send the operator back here.
//
// Owns org 50051 (test/fixtures/resume-pay-scotland-org.js), so it can run
// alongside the other specs. It clears the org's change requests first, so it
// can be re-run, and submits one charged change: adding registered ORS 002.
describe(`RA-932: resume to pay with no card goes to bank transfer ${DOCKER_ONLY_TAG}`, () => {
  const [SITE_ID] = registeredSiteIds(2, 1)

  let applicationId

  before(async function () {
    skipDockerOnlyOnDeployedEnvironment(this)
    await clearSandboxChangeRequests(ORGANISATION_ID)
  })

  beforeEach(async () => {
    await browser.deleteCookies()
    await LoginPage.open()
    await LoginPage.openOperatorLogin()
    await LoginPage.loginAsOperator()
    if (!applicationId) {
      const year = await readSeededYear({
        managePath: MANAGE_PATH,
        organisationName: ORGANISATION_NAME,
        material: MATERIAL
      })
      applicationId = accreditationApplicationId(year)
    }
  })

  afterEach(async () => {
    await LoginPage.signOut()
  })

  it('skips "How would you like to pay?" and goes back to the application page', async () => {
    expect(
      await addSiteToChangeRequest(ORGANISATION_ID, applicationId, SITE_ID)
    ).toBeLessThan(300)
    const draft = (
      await getAccreditationChanges(ORGANISATION_ID, applicationId)
    ).requests.find((r) => r.status === 'InProgress')
    expect(draft).toBeDefined()
    const { requestId } = draft
    const applicationPath = `/change-applications/${requestId}`

    // Submitted through the declaration, as an operator would (the manage
    // pages first, for the session the in-year change pages read). The first
    // visit to /pay is unchanged (RA-900): the submitted page, with no card
    // to offer, and Pay later.
    await ManageRegistrationAccreditationPage.open(MANAGE_PATH)
    await ManageRegistrationAccreditationPage.openManageOverseasSites()
    await browser.url(
      `/accreditation/manage-overseas-sites/${applicationId}/declaration`
    )
    await SubmitApplicationPage.submitApplication()
    await waitForPath('/pay')
    await expect(PayPage.submittedPanel).toBeDisplayed()
    await expect(PayPage.payByCard).not.toBeExisting()
    const charge = await PayPage.total.getText()
    await PayPage.payLater()
    await waitForPath(MANAGE_PATH)

    await InYearChangeApplicationPage.open(`${MANAGE_PATH}${applicationPath}`)
    await expect(InYearChangeApplicationPage.pageHeading).toHaveText(
      'In-year change application'
    )
    await expect(InYearChangeApplicationPage.outstandingTotal).toHaveText(
      charge
    )
    await InYearChangeApplicationPage.payApplicationCharge()

    // Straight to the bank details: no choice page on the way.
    await waitForPath('/bank-transfer')
    await expect(InYearBankTransferPage.pageHeading).toHaveText(
      'Pay by bank transfer'
    )
    await expect(InYearBankTransferPage.bankAmount).toHaveText(charge)
    await expect(PayPage.payByCard).not.toBeExisting()
    await expect(PayPage.payByBankTransferOption).not.toBeExisting()
    await expect(
      $('//*[normalize-space()="How would you like to pay?"]')
    ).not.toBeExisting()

    // Back goes to the application page, not to /pay?resume=1, which would
    // only come straight back here.
    await expect(InYearChangeApplicationPage.backLink).toHaveAttribute(
      'href',
      expect.stringContaining(`${MANAGE_PATH}${applicationPath}`)
    )
    await InYearBankTransferPage.clickAndWaitForNextPage(
      InYearChangeApplicationPage.backLink
    )
    await waitForPath(applicationPath)
    await expect(InYearChangeApplicationPage.pageHeading).toHaveText(
      'In-year change application'
    )
  })
})
