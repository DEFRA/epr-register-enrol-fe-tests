import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import PayPage, { PAYMENT_OPTIONS } from 'page-objects/pay.page'
import InYearChangeApplicationPage from 'page-objects/in-year-change-application.page'
import InYearBankTransferPage from 'page-objects/in-year-bank-transfer.page'
import InYearPaymentSummaryPage from 'page-objects/in-year-payment-summary.page'
import ChangeRequestsPage from 'page-objects/change-requests.page'
import {
  addSiteToChangeRequest,
  getAccreditationChanges
} from '../helpers/case-management.js'
import {
  DOCKER_ONLY_TAG,
  skipDockerOnlyOnDeployedEnvironment
} from '../helpers/docker-only.js'
import {
  clearSandboxChangeRequests,
  markChangeRequestDulyMade,
  recordCardPayment
} from '../helpers/sandbox-mongo.js'
import { readSeededYear } from '../helpers/seeded-year.js'
import { STATUS_TAG_CLASSES } from '../helpers/status-tags.js'
import { waitForPath } from '../helpers/wait-for-url.js'
import {
  ORGANISATION_ID,
  ORGANISATION_NAME,
  MATERIAL,
  MANAGE_PATH,
  registeredSiteIds,
  accreditationApplicationId
} from '../fixtures/payment-journeys-org.js'

// RA-875: an operator who submits an in-year change without paying comes back
// to pay it: the manage page lists the submission with "View and pay", which
// opens its in-year change application page, whose "Pay application charge"
// asks how to pay, card or bank transfer. Paid by card, the submission is off
// the manage page's table at once; chosen to pay by bank transfer, it stays
// there to pay for until the regulator marks it duly made, then leaves the
// table too. RA-876: the Manage overseas reprocessing sites page offers the
// same "View and pay" on the ORS's row while unpaid, and "View change
// application", to the In-year change applications list, once paid.
//
// Card payment itself goes to GOV.UK Pay, which this stack has no key for, so
// once the operator has chosen card, recordCardPayment records the paid card
// payment the backend records when GOV.UK Pay's success comes back. Nor does
// it run Case Management, so markChangeRequestDulyMade stands in for its
// DulyMade push once the regulator has the bank transfer.
//
// Serial: it drives org 50044 (test/fixtures/payment-journeys-org.js) with
// ra-600-pay-for-in-year-changes.e2e.js, whose change requests would share
// its draft were the two to run at once. It clears the org's change requests
// first, so it can be re-run, and uses registered sites ORS 020 and 021,
// which ra-600 (ORS 001 to 003 and 022 to 174) leaves alone, one submission
// each, in file order.
describe(`RA-875: return to pay for an in-year change ${DOCKER_ONLY_TAG}`, () => {
  const [CARD_SITE_ID, BANK_TRANSFER_SITE_ID] = registeredSiteIds(20, 2)
  const CHARGE = '£328.00'
  const SUBMISSION_REFERENCE = /^SUB-\d{4}-\d{4,}$/

  let applicationId
  let changePath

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
      changePath = `/accreditation/manage-overseas-sites/${applicationId}`
    }
  })

  afterEach(async () => {
    await LoginPage.signOut()
  })

  // Adds the site to the draft and submits it through the declaration, as an
  // operator would (the manage pages first, for the session the in-year
  // change pages read). Returns the submitted request's id and the submission
  // reference Case Management gave it (this stack's stub gives one too).
  async function submitSite(siteId) {
    expect(
      await addSiteToChangeRequest(ORGANISATION_ID, applicationId, siteId)
    ).toBeLessThan(300)
    const { requests } = await getAccreditationChanges(
      ORGANISATION_ID,
      applicationId
    )
    const draft = requests.find((r) => r.status === 'InProgress')
    expect(draft).toBeDefined()

    await ManageRegistrationAccreditationPage.open(MANAGE_PATH)
    await ManageRegistrationAccreditationPage.openManageOverseasSites()
    await browser.url(`${changePath}/declaration`)
    await SubmitApplicationPage.submitApplication()
    await waitForPath('/pay')
    await expect(PayPage.submittedPanel).toBeDisplayed()
    await expect(PayPage.total).toHaveText(CHARGE)

    const submitted = (
      await getAccreditationChanges(ORGANISATION_ID, applicationId)
    ).requests.find((r) => r.requestId === draft.requestId)
    const reference = submitted?.submissionReference
    if (!SUBMISSION_REFERENCE.test(reference ?? '')) {
      throw new Error(
        `Submitted request ${draft.requestId} has no submission reference ` +
          `(got ${JSON.stringify(reference)}): the backend should get one ` +
          'from Case Management, or its stub (CaseWorking__UseStub=true)'
      )
    }
    return { requestId: draft.requestId, reference }
  }

  const submissionKey = (requestId) => `submission-${requestId}`
  const applicationHref = (requestId, from) =>
    `${MANAGE_PATH}/change-applications/${requestId}?from=${from}`

  // The manage page's row for the unpaid submission: its bold submission
  // reference, type, charge, blue Submitted tag and "View and pay" to its
  // application page.
  async function expectUnpaidRow({ requestId, reference }) {
    const key = submissionKey(requestId)
    await ManageRegistrationAccreditationPage.open(MANAGE_PATH)
    expect(
      await ManageRegistrationAccreditationPage.changeRequestsRowKeys()
    ).toContain(key)
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsApplication(key).$(
        'strong'
      )
    ).toHaveText(reference)
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsType(key)
    ).toHaveText('Overseas reprocessing sites')
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsCharge(key)
    ).toHaveText(CHARGE)
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsStatus(key)
    ).toHaveText('Submitted')
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsStatus(key)
    ).toHaveElementClass(STATUS_TAG_CLASSES.Submitted)
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsAction(key)
    ).toHaveText(expect.stringContaining('View and pay'))
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsAction(key)
    ).toHaveAttribute(
      'href',
      expect.stringContaining(applicationHref(requestId, 'manage'))
    )
  }

  // The ORS's row on Manage overseas reprocessing sites while unpaid: its
  // own Registered status and only "View and pay".
  async function expectOrsViewAndPay(siteId, requestId) {
    await ManageRegistrationAccreditationPage.open(MANAGE_PATH)
    await ManageRegistrationAccreditationPage.openManageOverseasSites()
    await ManageOverseasSitesPage.goToSite(siteId)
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
      expect.stringContaining(applicationHref(requestId, 'overseas-sites'))
    )
    await expect(
      ManageOverseasSitesPage.viewRequestLink(siteId)
    ).not.toBeExisting()
  }

  // From the manage page's "View and pay" to "How would you like to pay?",
  // which offers card and bank transfer.
  async function returnToPayFromManagePage(requestId) {
    await ManageRegistrationAccreditationPage.open(MANAGE_PATH)
    await ManageRegistrationAccreditationPage.clickAndWaitForNextPage(
      ManageRegistrationAccreditationPage.changeRequestsAction(
        submissionKey(requestId)
      )
    )
    await waitForPath(`/change-applications/${requestId}`)
    await expect(InYearChangeApplicationPage.pageHeading).toHaveText(
      'In-year change application'
    )
    await expect(InYearChangeApplicationPage.sites).toBeElementsArrayOfSize(1)
    await expect(InYearChangeApplicationPage.outstandingTotal).toHaveText(
      CHARGE
    )
    await expect(InYearChangeApplicationPage.cancelLink).toHaveAttribute(
      'href',
      MANAGE_PATH
    )
    await InYearChangeApplicationPage.payApplicationCharge()

    await waitForPath('/pay')
    await expect(PayPage.submittedPanel).not.toBeExisting()
    await PayPage.expectPaymentOptions(PAYMENT_OPTIONS.cardOrBankTransfer)
  }

  it('returns to pay by card from "View and pay", and the paid submission leaves the manage page table', async () => {
    const submission = await submitSite(CARD_SITE_ID)
    const { requestId, reference } = submission
    await PayPage.payLater()
    // RA-497: Pay later goes back to the manage page, an exporter's too.
    await waitForPath(MANAGE_PATH)

    await expectUnpaidRow(submission)
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsAction('draft')
    ).not.toBeExisting()
    await expectOrsViewAndPay(CARD_SITE_ID, requestId)

    await returnToPayFromManagePage(requestId)
    await PayPage.payByCard.click()
    await expect(PayPage.payByCard).toBeSelected()
    expect(await recordCardPayment(requestId)).toEqual(
      expect.objectContaining({ items: 1, amountPence: 32800 })
    )

    // RA-776: the paid application links to its payment summary. RA-497:
    // whose Return to home goes to the manage page, an exporter's too.
    await InYearChangeApplicationPage.open(
      `${MANAGE_PATH}/change-applications/${requestId}`
    )
    await InYearChangeApplicationPage.clickAndWaitForNextPage(
      InYearChangeApplicationPage.paymentSummaryLink
    )
    await waitForPath('/payment-summary')
    await expect(InYearPaymentSummaryPage.totalPaid).toHaveText(CHARGE)
    await expect(InYearPaymentSummaryPage.returnHomeLink).toHaveText(
      'Return to home'
    )
    await expect(InYearPaymentSummaryPage.returnHomeLink).toHaveAttribute(
      'href',
      MANAGE_PATH
    )

    // Paid by card: nothing left to pay, so no row, though not yet duly made.
    await ManageRegistrationAccreditationPage.open(MANAGE_PATH)
    expect(
      await ManageRegistrationAccreditationPage.changeRequestsRowKeys()
    ).not.toContain(submissionKey(requestId))
    await expect(
      ManageRegistrationAccreditationPage.viewChangeRequestsLink
    ).toBeDisplayed()

    // RA-876: the ORS's row now offers "View change application", to the
    // In-year change applications list filtered to the submission's
    // reference.
    await ManageRegistrationAccreditationPage.openManageOverseasSites()
    await ManageOverseasSitesPage.goToSite(CARD_SITE_ID)
    await expect(ManageOverseasSitesPage.orsStatusTag(CARD_SITE_ID)).toHaveText(
      'Registered'
    )
    await expect(
      ManageOverseasSitesPage.payRequestLink(CARD_SITE_ID)
    ).not.toBeExisting()
    await expect(
      ManageOverseasSitesPage.viewRequestLink(CARD_SITE_ID)
    ).toHaveText(expect.stringContaining('View change application'))
    await expect(
      ManageOverseasSitesPage.viewRequestLink(CARD_SITE_ID)
    ).toHaveAttribute(
      'href',
      `${MANAGE_PATH}/change-requests?reference=${encodeURIComponent(reference)}`
    )
    await ManageOverseasSitesPage.clickAndWaitForNextPage(
      ManageOverseasSitesPage.viewRequestLink(CARD_SITE_ID)
    )
    await waitForPath('/change-requests')
    await expect(ChangeRequestsPage.pageHeading).toBeDisplayed()
    expect(
      await ChangeRequestsPage.selectedFilterText(
        ChangeRequestsPage.referenceFilter
      )
    ).toBe(reference)
  })

  it('keeps "View and pay" after choosing to pay by bank transfer, and still offers card, until the application is duly made', async () => {
    const submission = await submitSite(BANK_TRANSFER_SITE_ID)
    const { requestId, reference } = submission
    await PayPage.payByBankTransfer(PAYMENT_OPTIONS.cardOrBankTransfer)
    await waitForPath('/bank-transfer')
    await expect(InYearBankTransferPage.bankAmount).toHaveText(CHARGE)

    // A bank transfer counts only once the regulator duly makes the
    // application, so the submission is still there to pay for.
    await expectUnpaidRow(submission)
    await expectOrsViewAndPay(BANK_TRANSFER_SITE_ID, requestId)

    await returnToPayFromManagePage(requestId)
    await PayPage.payByBankTransfer(PAYMENT_OPTIONS.cardOrBankTransfer)
    await waitForPath('/bank-transfer')
    await expect(InYearBankTransferPage.bankAmount).toHaveText(CHARGE)
    await expectUnpaidRow(submission)

    // The regulator has the bank transfer and duly makes the application: the
    // backend counts a duly made item as paid, so nothing is left to pay.
    expect(await markChangeRequestDulyMade(requestId)).toEqual({ items: 1 })
    await ManageRegistrationAccreditationPage.open(MANAGE_PATH)
    expect(
      await ManageRegistrationAccreditationPage.changeRequestsRowKeys()
    ).not.toContain(submissionKey(requestId))

    // RA-876: the ORS's row now offers "View change application" instead.
    await ManageRegistrationAccreditationPage.openManageOverseasSites()
    await ManageOverseasSitesPage.goToSite(BANK_TRANSFER_SITE_ID)
    await expect(
      ManageOverseasSitesPage.payRequestLink(BANK_TRANSFER_SITE_ID)
    ).not.toBeExisting()
    await expect(
      ManageOverseasSitesPage.viewRequestLink(BANK_TRANSFER_SITE_ID)
    ).toHaveText(expect.stringContaining('View change application'))
    await expect(
      ManageOverseasSitesPage.viewRequestLink(BANK_TRANSFER_SITE_ID)
    ).toHaveAttribute(
      'href',
      `${MANAGE_PATH}/change-requests?reference=${encodeURIComponent(reference)}`
    )
  })
})
