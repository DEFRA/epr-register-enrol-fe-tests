import { browser, expect } from '@wdio/globals'
import AddToAccreditationPage from 'page-objects/add-to-accreditation.page'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import ChangeRequestResponsePage from 'page-objects/change-request-response.page'
import CmQueryPage from 'page-objects/cm-query.page'
import CmWorkItemPage from 'page-objects/cm-work-item.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import PayPage, { PAYMENT_OPTIONS } from 'page-objects/pay.page'
// The add-to-accreditation summary's interim section is the update page's,
// with the same test ids, so its interim methods drive both.
import InterimSitesSection from 'page-objects/update-overseas-site.page'

import {
  WORK_ITEM_STATES,
  approveWorkItem,
  confirmApplicantContact,
  dulyMakeWorkItem,
  signInToCaseManagement
} from '../../helpers/case-management-journey.js'
import {
  backendChangeItem,
  clearChangeRequests,
  discardOverseasSitesSnapshot,
  orsWorkItemsFor,
  resetOverseasSites,
  skipUnlessMonorepoRun,
  waitForBackendItemStatus
} from '../../helpers/monorepo.js'
import { continueReview } from '../../helpers/monorepo-case-management.js'
import { signInAsOperator } from '../../helpers/monorepo-journey.js'
import { reportDetails, reportStep } from '../../helpers/report-step.js'
import { requireStage } from '../../helpers/require-stage.js'
import { readSeededYear } from '../../helpers/seeded-year.js'
import { waitForPath } from '../../helpers/wait-for-url.js'
import {
  MANAGE_PATH,
  MATERIAL,
  ORGANISATION_ID,
  ORGANISATION_NAME,
  ORS,
  OVERSEAS_SITES_PATH,
  accreditationApplicationId
} from '../../fixtures/in-year-update-org.js'

// Runs only against the DEFRA/epr-register-enrol monorepo's local stack:
// npm run test:monorepo (wdio.monorepo.conf.js). Never in CI.
//
// RA-856 AC02B: the response to a query on an Add registered ORS to the
// accreditation request can add and remove interim sites, and the grant keeps
// what the response left.
//
//   1 operator    adds org 50025's registered ORS C to the accreditation with
//                 a new interim site, Namur Depot, and submits and pays
//   2 regulator   duly makes it, starts the assessment and queries it
//   3 operator    removes Namur Depot in the response, adds Bruges Yard and
//                 resubmits
//   4 regulator   sees the item Updated; it adds Bruges Yard only
//   5 regulator   continues the review, approves it and confirms contact
//   6 operator    C has Bruges Yard as an interim site, and not Namur Depot
//
// The run first deletes 50025's change requests and the case management work
// items they raised, and restores C if a killed run left it changed; the after
// hook does the same. Approving changes C for good, so the hooks put it back.

const REMOVED = { siteName: 'Namur Depot', country: 'Belgium', codes: ['R13'] }
const RESPONSE_ADDED = {
  siteName: 'Bruges Yard',
  townOrCity: 'Bruges',
  country: 'Belgium',
  codes: ['R13']
}
const QUERY_NOTE = 'Please review the interim sites for this ORS.'

describe('RA-856: answering a query on an add-ORS request by changing its interim sites @monorepo', () => {
  const progress = {}

  const lookup = (itemId) => ({
    organisationId: ORGANISATION_ID,
    applicationId: progress.applicationId,
    matches: (item) => item.itemId === itemId
  })
  const waitForItemStatus = (itemId, status) =>
    waitForBackendItemStatus({ ...lookup(itemId), status })

  async function workItem() {
    const [item] = await orsWorkItemsFor({ organisationId: ORGANISATION_ID })
    return item
  }

  before(function () {
    skipUnlessMonorepoRun(this)
  })

  before(async () => {
    await clearChangeRequests({ organisationId: ORGANISATION_ID })
    await resetOverseasSites({
      organisationId: ORGANISATION_ID,
      siteIds: [ORS.c.siteId]
    })
    progress.prepared = true
    await browser.deleteCookies()
    await signInAsOperator()
  })

  after(async () => {
    if (!progress.prepared) {
      return
    }
    await clearChangeRequests({ organisationId: ORGANISATION_ID })
    await resetOverseasSites({
      organisationId: ORGANISATION_ID,
      siteIds: [ORS.c.siteId]
    })
    await discardOverseasSitesSnapshot(ORGANISATION_ID)
  })

  it('Operator: adds C with a new interim site and submits the request', async () => {
    const year = await readSeededYear({
      managePath: MANAGE_PATH,
      organisationName: ORGANISATION_NAME,
      material: MATERIAL
    })
    progress.applicationId = accreditationApplicationId(year)

    await browser.url(OVERSEAS_SITES_PATH)
    await ManageOverseasSitesPage.addToAccreditation(ORS.c.siteId)
    await waitForPath(`/add/${ORS.c.siteId}`)
    await InterimSitesSection.newInterimSite(REMOVED)
    await waitForPath(`/add/${ORS.c.siteId}`)

    await AddToAccreditationPage.continue()
    await waitForPath('/change-application')
    await AccreditationRequestsPage.continue()
    await waitForPath('/declaration')
    await SubmitApplicationPage.submitApplication()
    await waitForPath('/pay')
    await PayPage.payByBankTransfer(PAYMENT_OPTIONS.cardOrBankTransfer)
    await waitForPath('/bank-transfer')

    const item = await workItem()
    reportDetails('Work item', item)
    expect(item.addedInterimSiteNames).toEqual([REMOVED.siteName])
    progress.workItemId = item.id
    progress.itemId = (
      await backendChangeItem({
        organisationId: ORGANISATION_ID,
        applicationId: progress.applicationId,
        matches: (i) => i.siteId === ORS.c.siteId
      })
    )?.itemId
    expect(progress.itemId).toBeTruthy()
    progress.submitted = true
  })

  it('Regulator: duly makes it, starts the assessment and queries it', async function () {
    requireStage(this, progress, 'submitted')
    await signInToCaseManagement()
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()
    // Continue review is only offered once an assessment is under way.
    await dulyMakeWorkItem()
    await CmWorkItemPage.assignToYourself()
    await CmWorkItemPage.startQuery()
    await waitForPath('/query')
    await CmQueryPage.sendQuery({ sections: [], reason: QUERY_NOTE })
    await CmWorkItemPage.waitUntilLoaded()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.queried)
    progress.queried = true
  })

  it('Operator: removes the added interim site, adds another and resubmits', async function () {
    requireStage(this, progress, 'queried')
    const itemPath = `${MANAGE_PATH}/change-requests/${progress.itemId}`
    await signInAsOperator()
    await waitForItemStatus(progress.itemId, 'Queried')

    await reportStep('Operator: remove the added interim site', async () => {
      await browser.url(itemPath)
      await ChangeRequestDetailPage.pageHeading.waitForDisplayed()
      await ChangeRequestDetailPage.removeInterimSite(REMOVED.siteName)
      await waitForPath(itemPath)
      await expect(ChangeRequestDetailPage.interimSites).not.toExist()
    })

    await reportStep('Operator: add another interim site', async () => {
      await ChangeRequestResponsePage.addInterimSite(RESPONSE_ADDED)
      await waitForPath(itemPath)
      await expect(ChangeRequestDetailPage.interimSites).toHaveText(
        expect.stringContaining(RESPONSE_ADDED.siteName)
      )
    })

    await reportStep('Operator: send the response', async () => {
      await ChangeRequestDetailPage.saveAndContinue()
      await waitForPath(`${itemPath}/declaration`)
      await SubmitApplicationPage.submitApplication()
      await waitForPath(MANAGE_PATH)
      await expect(
        ManageRegistrationAccreditationPage.successBanner
      ).toHaveText(expect.stringContaining('Application updated'))
      await waitForItemStatus(progress.itemId, 'Updated')
    })
    progress.updated = true
  })

  it('Regulator: sees the request add only the interim site from the response', async function () {
    requireStage(this, progress, 'updated')
    const item = await workItem()
    reportDetails('Work item after the response', item)
    expect(item.addedInterimSiteNames).toEqual([RESPONSE_ADDED.siteName])

    await signInToCaseManagement()
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.updated)
  })

  it('Regulator: continues the review, approves it and confirms contact', async function () {
    requireStage(this, progress, 'updated')
    await signInToCaseManagement()
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()

    await continueReview()
    await approveWorkItem({ note: 'RA-856 e2e: the response is fine.' })
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.approved)
    await confirmApplicantContact()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.granted)
    progress.granted = true
  })

  it('Operator: C has the interim site from the response, and not the removed one', async function () {
    requireStage(this, progress, 'granted')
    await signInAsOperator()
    // Confirming contact pushes the decision in the background.
    await waitForItemStatus(progress.itemId, 'Approved')
    await browser.url(OVERSEAS_SITES_PATH)
    await ManageOverseasSitesPage.changeSite(ORS.c.siteId)
    await waitForPath(`/update/${ORS.c.siteId}`)
    expect(
      await InterimSitesSection.interimKeyNamed(RESPONSE_ADDED.siteName)
    ).toBeTruthy()
    expect(
      await InterimSitesSection.interimKeyNamed(REMOVED.siteName)
    ).toBeUndefined()
  })
})
