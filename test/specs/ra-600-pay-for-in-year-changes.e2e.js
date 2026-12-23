import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import PayPage, { PAYMENT_OPTIONS } from 'page-objects/pay.page'
import InYearChangeApplicationPage from 'page-objects/in-year-change-application.page'
import InYearBankTransferPage from 'page-objects/in-year-bank-transfer.page'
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
import { waitForPath } from '../helpers/wait-for-url.js'
import {
  ORGANISATION_ID,
  ORGANISATION_NAME,
  MATERIAL,
  MANAGE_PATH,
  ACCREDITED_SITE_ID,
  registeredSiteIds,
  extraRegisteredSiteIds,
  accreditationApplicationId
} from '../fixtures/payment-journeys-org.js'

// RA-600: after the declaration a charged in-year change asks how to pay;
// the operator can pay later and come back to pay through the rows' "View and
// pay" link on the manage ORS page (RA-659, RA-876); over the
// card limit only bank transfer is offered; and a free change has no payment
// step. Card payment itself goes to GOV.UK Pay, which this stack has no key
// for, so it is left to the backend's and frontend's own tests and to manual
// testing against the sandbox.
//
// Owns org 50044 (test/fixtures/payment-journeys-org.js). Each `it()` builds
// its own request through the backend's API, then submits it through the
// declaration page. Submitting is one-way, so they run in file order, each
// on sites the others leave alone. Requests an earlier run left on the org
// stay, so each `it()` finds its own by the request id it built rather than
// by position or count.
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

  async function addSites(siteIds) {
    for (const siteId of siteIds) {
      expect(
        await addSiteToChangeRequest(ORGANISATION_ID, applicationId, siteId)
      ).toBeLessThan(300)
    }
  }

  // The in-progress request addSites built: the one this `it()` submits.
  async function currentRequestId() {
    const { requests } = await getAccreditationChanges(
      ORGANISATION_ID,
      applicationId
    )
    const current = requests.find((r) => r.status === 'InProgress')
    expect(current).toBeDefined()
    return current.requestId
  }

  // The manage pages put the accreditation in the session that the in-year
  // change pages read, so open them first, as an operator would.
  async function submitThroughDeclaration() {
    await ManageRegistrationAccreditationPage.open(MANAGE_PATH)
    await ManageRegistrationAccreditationPage.openManageOverseasSites()
    await browser.url(`${changePath}/declaration`)
    await SubmitApplicationPage.submitApplication()
  }

  it('asks how to pay, and an application paid later is returned to from its rows on the manage ORS page (RA-718, RA-659, RA-876)', async () => {
    const siteIds = registeredSiteIds(2, 2)
    await addSites(siteIds)
    const requestId = await currentRequestId()
    await submitThroughDeclaration()

    await waitForPath('/pay')
    await expect(PayPage.submittedPanel).toBeDisplayed()
    // Without case management (this repo's sandbox runs with
    // AccreditationChanges__SubmitToCaseManagement=false) there are no
    // references. With it (the mono repo), the two sites are a batch, shown by
    // their one submission reference.
    const references = await PayPage.references.map((el) => el.getText())
    if (references.length > 0) {
      expect(references).toEqual([expect.stringMatching(/^SUB-\d{4}-\d+$/)])
    }
    await expect(PayPage.total).toHaveText('£656.00')
    await PayPage.expectPaymentOptions(PAYMENT_OPTIONS.cardOrBankTransfer)

    // Pay later: back to the manage page, an exporter's too (RA-497). Nothing
    // is paid, so each of the application's rows offers "View and pay"
    // (RA-659), keeping its own Registered status (RA-876).
    await PayPage.payLater()
    await waitForPath(MANAGE_PATH)
    await ManageRegistrationAccreditationPage.openManageOverseasSites()
    for (const siteId of siteIds) {
      await expect(ManageOverseasSitesPage.orsStatusTag(siteId)).toHaveText(
        'Registered'
      )
      await expect(ManageOverseasSitesPage.payRequestLink(siteId)).toHaveText(
        expect.stringContaining('View and pay')
      )
      await expect(
        ManageOverseasSitesPage.payRequestLink(siteId)
      ).toHaveAttribute(
        'href',
        expect.stringContaining(
          `/change-applications/${requestId}?from=overseas-sites`
        )
      )
      await expect(
        ManageOverseasSitesPage.viewRequestLink(siteId)
      ).not.toBeExisting()
    }
    await ManageOverseasSitesPage.clickAndWaitForNextPage(
      ManageOverseasSitesPage.payRequestLink(siteIds[0])
    )
    await waitForPath(`/change-applications/${requestId}`)
    // RA-876 (Q29): Cancel and Back return to the manage ORS page.
    await expect(InYearChangeApplicationPage.backLink).toHaveAttribute(
      'href',
      `${MANAGE_PATH}/overseas-sites`
    )
    await expect(InYearChangeApplicationPage.cancelLink).toHaveAttribute(
      'href',
      `${MANAGE_PATH}/overseas-sites`
    )
    await expect(InYearChangeApplicationPage.pageHeading).toHaveText(
      'In-year change application'
    )
    await expect(InYearChangeApplicationPage.sites).toBeElementsArrayOfSize(2)
    await expect(InYearChangeApplicationPage.outstandingTotal).toHaveText(
      '£656.00'
    )

    // RA-875: Cancel and Back return to where it was opened from, the
    // manage page when it isn't said.
    const applicationPath = `${MANAGE_PATH}/change-applications/${requestId}`
    for (const [from, exit] of [
      ['', MANAGE_PATH],
      ['?from=change-requests', `${MANAGE_PATH}/change-requests`],
      ['?from=overseas-sites', `${MANAGE_PATH}/overseas-sites`],
      ['?from=https%3A%2F%2Fexample.com', MANAGE_PATH]
    ]) {
      await InYearChangeApplicationPage.open(`${applicationPath}${from}`)
      await expect(InYearChangeApplicationPage.backLink).toHaveAttribute(
        'href',
        exit
      )
      await expect(InYearChangeApplicationPage.cancelLink).toHaveAttribute(
        'href',
        exit
      )
    }
    await InYearChangeApplicationPage.payApplicationCharge()

    // Back to the choice, without the submitted panel (Figma: "How would you
    // like to pay?"); bank transfer goes to the bank details.
    await waitForPath('/pay')
    expect(new URL(await browser.getUrl()).searchParams.get('resume')).toBe('1')
    await expect(PayPage.submittedPanel).not.toBeExisting()
    await PayPage.payByBankTransfer(PAYMENT_OPTIONS.cardOrBankTransfer)
    await waitForPath('/bank-transfer')
    await expect(InYearBankTransferPage.bankAmount).toHaveText('£656.00')
    // The reference to quote (RA-722): an England exporter's, by org number.
    await expect(InYearBankTransferPage.paymentReference).toHaveText(
      `PR/PK/EXP/${ORGANISATION_ID}`
    )
    // RA-497: home is the manage page, an exporter's too.
    await expect(InYearBankTransferPage.returnHomeLink).toHaveText(
      'Return to home'
    )
    await expect(InYearBankTransferPage.returnHomeLink).toHaveAttribute(
      'href',
      MANAGE_PATH
    )
  })

  it('offers only bank transfer over the £50,000 card limit (RA-718 AC04, RA-934)', async () => {
    // 153 sites at £328.00 is £50,184.00.
    await addSites(extraRegisteredSiteIds(22, 153))
    await submitThroughDeclaration()

    await waitForPath('/pay')
    await expect(PayPage.total).toHaveText('£50,184.00')
    await expect(PayPage.cardNotAvailable).toHaveText(
      expect.stringContaining(
        "is more than the card payment limit of £50,000. You'll need to pay by bank transfer."
      )
    )
    await PayPage.payByBankTransfer(PAYMENT_OPTIONS.bankTransferOnly)
    await waitForPath('/bank-transfer')
    await expect(InYearBankTransferPage.bankAmount).toHaveText('£50,184.00')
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
    const requestId = await currentRequestId()
    await submitThroughDeclaration()

    await waitForPath('/submitted')
    const { requests } = await getAccreditationChanges(
      ORGANISATION_ID,
      applicationId
    )
    const submitted = requests.find((r) => r.requestId === requestId)
    expect(submitted?.status).toBe('Submitted')
    expect(submitted.charge.totalPence).toBe(0)

    // RA-876: nothing to pay, so the manage ORS page's row offers "View
    // change application", to the In-year change applications list filtered
    // to its reference (unfiltered without case management, which gives it
    // none), not "View and pay".
    await ManageRegistrationAccreditationPage.open(MANAGE_PATH)
    await ManageRegistrationAccreditationPage.openManageOverseasSites()
    await expect(
      ManageOverseasSitesPage.payRequestLink(ACCREDITED_SITE_ID)
    ).not.toBeExisting()
    await expect(
      ManageOverseasSitesPage.viewRequestLink(ACCREDITED_SITE_ID)
    ).toHaveText(expect.stringContaining('View change application'))
    await expect(
      ManageOverseasSitesPage.viewRequestLink(ACCREDITED_SITE_ID)
    ).toHaveAttribute(
      'href',
      expect.stringMatching(
        new RegExp(`${MANAGE_PATH}/change-requests(\\?reference=.+)?$`)
      )
    )
  })
})
