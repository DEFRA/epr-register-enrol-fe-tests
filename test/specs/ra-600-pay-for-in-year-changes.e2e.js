import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import PayPage from 'page-objects/pay.page'
import InYearChangeApplicationPage from 'page-objects/in-year-change-application.page'
import ViewPaymentDetailsPage from 'page-objects/view-payment-details.page'
import {
  addSiteToChangeRequest,
  getAccreditationChanges,
  patchChangeRequestSite
} from '../helpers/case-management.js'
import {
  DOCKER_ONLY_TAG,
  skipDockerOnlyOnDeployedEnvironment
} from '../helpers/docker-only.js'
import { readSeededYear } from '../helpers/seeded-year.js'
import { waitForUrl } from '../helpers/wait-for-url.js'
import {
  ORGANISATION_ID,
  ORGANISATION_NAME,
  MATERIAL,
  MANAGE_PATH,
  ACCREDITED_SITE_ID,
  registeredSiteIds,
  accreditationApplicationId
} from '../fixtures/payment-journeys-org.js'

// RA-600: after the declaration a charged in-year change asks how to pay;
// the operator can pay later, find the application again from the dashboard
// and come back to pay; over the card limit only bank transfer is offered;
// and a free change has no payment step. Card payment itself goes to GOV.UK
// Pay, which this stack has no key for, so it is left to the backend's and
// frontend's own tests and to manual testing against the sandbox.
//
// Owns org 50028 (test/fixtures/payment-journeys-org.js). Each `it()` builds
// its own request through the backend's API, then submits it through the
// declaration page. Submitting is one-way, so they run in file order, each
// on sites the others leave alone.
describe(`RA-600: pay for an in-year change ${DOCKER_ONLY_TAG}`, () => {
  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  let applicationId
  let changePath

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
      changePath = `/accreditation/manage-overseas-sites/${applicationId}`
    }
  })

  afterEach(async () => {
    await LoginPage.signOut()
  })

  async function waitForPath(suffix) {
    await waitForUrl(
      (url) => new URL(url).pathname.endsWith(suffix),
      `Did not reach ${suffix}`,
      { timeout: 30000 }
    )
  }

  async function addSites(siteIds) {
    for (const siteId of siteIds) {
      expect(
        await addSiteToChangeRequest(ORGANISATION_ID, applicationId, siteId)
      ).toBeLessThan(300)
    }
  }

  // The manage pages put the accreditation in the session that the in-year
  // change pages read, so open them first, as an operator would.
  async function submitThroughDeclaration() {
    await ManageRegistrationAccreditationPage.open(MANAGE_PATH)
    await ManageRegistrationAccreditationPage.openManageOverseasSites()
    await browser.url(`${changePath}/declaration`)
    await SubmitApplicationPage.submitApplication()
  }

  it('asks how to pay, and an application paid later can be found and paid from the dashboard (RA-718, RA-777)', async () => {
    await addSites(registeredSiteIds(2, 2))
    await submitThroughDeclaration()

    await waitForPath('/pay')
    await expect(PayPage.submittedPanel).toBeDisplayed()
    // No case references here: this sandbox submits without case management
    // (AccreditationChanges__SubmitToCaseManagement=false), so none are shown.
    await expect(PayPage.total).toHaveText('£656.00')
    await expect(PayPage.payByCard).toBeExisting()
    await expect(PayPage.payByBankTransferOption).toBeExisting()

    // Pay later: nothing is paid and the dashboard says so.
    await PayPage.payLater()
    await ManageRegistrationAccreditationPage.open(MANAGE_PATH)
    await expect(
      ManageRegistrationAccreditationPage.outstandingPaymentBanner
    ).toHaveText(
      expect.stringContaining(
        'You still need to pay for the in year change application that you submitted.'
      )
    )
    const links =
      await ManageRegistrationAccreditationPage.outstandingPaymentLinks
    expect(links).toHaveLength(1)

    // The application: its sites, what it owes, and the way back to paying.
    await links[0].click()
    await waitForPath('/application')
    await expect(InYearChangeApplicationPage.pageHeading).toHaveText(
      'In year change application'
    )
    await expect(InYearChangeApplicationPage.sites).toBeElementsArrayOfSize(2)
    await expect(InYearChangeApplicationPage.outstandingTotal).toHaveText(
      '£656.00'
    )
    await InYearChangeApplicationPage.payApplicationCharge()

    // Back to the choice, without the submitted panel (Figma: "How would you
    // like to pay?"); bank transfer goes to the bank details.
    await waitForPath('/pay')
    expect(new URL(await browser.getUrl()).searchParams.get('resume')).toBe('1')
    await expect(PayPage.submittedPanel).not.toBeExisting()
    await PayPage.payByBankTransfer()
    await waitForPath('/payment')
    await expect(ViewPaymentDetailsPage.amountDue).toHaveText(
      expect.stringContaining('£656.00')
    )
  })

  it('offers only bank transfer over the £5,000 card limit (RA-718 AC04)', async () => {
    // 16 sites at £328 is £5,248.
    await addSites(registeredSiteIds(4, 16))
    await submitThroughDeclaration()

    await waitForPath('/pay')
    await expect(PayPage.total).toHaveText('£5,248.00')
    await expect(PayPage.payByCard).not.toBeExisting()
    await expect(PayPage.cardNotAvailable).toHaveText(
      expect.stringContaining('card payment limit of £5,000.00')
    )
    await PayPage.payByBankTransfer()
    await waitForPath('/payment')
    await expect(ViewPaymentDetailsPage.amountDue).toHaveText(
      expect.stringContaining('£5,248.00')
    )
  })

  it('has no payment step for a change with no charge (RA-682 AC05)', async () => {
    expect(
      await addSiteToChangeRequest(
        ORGANISATION_ID,
        applicationId,
        ACCREDITED_SITE_ID,
        'update-overseas-site'
      )
    ).toBeLessThan(300)
    const { statusCode } = await patchChangeRequestSite(
      ORGANISATION_ID,
      applicationId,
      ACCREDITED_SITE_ID,
      { contactName: 'Updated Contact' }
    )
    expect(statusCode).toBeLessThan(300)
    await submitThroughDeclaration()

    await waitForPath('/submitted')
    const { requests } = await getAccreditationChanges(
      ORGANISATION_ID,
      applicationId
    )
    expect(requests[0].charge.totalPence).toBe(0)
  })
})
