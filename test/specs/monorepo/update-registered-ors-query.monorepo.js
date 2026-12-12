import { browser, expect } from '@wdio/globals'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import NewOrsCheckAnswersPage from 'page-objects/new-ors-check-answers.page'
import UpdateRegisteredOrsDetailsPage from 'page-objects/update-registered-ors-details.page'
import ChangeRequestsPage from 'page-objects/change-requests.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import CmQueryPage from 'page-objects/cm-query.page'
import CmWorkItemPage from 'page-objects/cm-work-item.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'

import {
  WORK_ITEM_STATES,
  approveWorkItem,
  confirmApplicantContact,
  dulyMakeWorkItem,
  signInToCaseManagement
} from '../../helpers/case-management-journey.js'

import {
  UPDATE_OVERSEAS_SITE_TYPE_ID,
  clearChangeRequests,
  discardOverseasSitesSnapshot,
  orsWorkItemsFor,
  resetOverseasSites,
  skipUnlessMonorepoRun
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
  OVERSEAS_SITES_PATH
} from '../../fixtures/in-year-update-org.js'

// Runs only against the DEFRA/epr-register-enrol monorepo's local stack:
// npm run test:monorepo (wdio.monorepo.conf.js). Never in CI.
//
// RA-856: an update to a registered ORS can be queried, and the operator can
// answer it. The response is kept beside what the update proposed.
//
//   1 operator    (org 50025) changes registered ORS C's name and submits; no
//                 charge, no payment page
//   2 regulator   duly makes it, starts the assessment and queries it (a
//                 reason only)
//   3 operator    renames the ORS in the response and resubmits
//   4 regulator   sees the item Updated with the operator response: the new
//                 name next to the name the update proposed
//   5 regulator   continues the review, approves it and confirms contact:
//                 Granted
//   6 operator    the ORS has the corrected name
//
// The run first deletes 50025's change requests and their work items, so check
// nobody is testing on 50025 by hand. Approving changes the ORS for good, so
// the hooks put it back (see resetOverseasSites).

const NEW_NAME = 'Ghent Recycling Renamed NV'
const CORRECTED_NAME = 'Ghent Recycling Lda'
const QUERY_NOTE = 'Please confirm the name of the site.'

describe('RA-856: querying an update to a registered ORS @monorepo', () => {
  const progress = {}

  // A registered ORS's update is on the registration's draft, so the operator
  // finds it on the in-year change applications list.
  async function operatorItem() {
    await browser.url(`${MANAGE_PATH}/change-requests`)
    for (const id of await ChangeRequestsPage.rowItemIds()) {
      if (
        (await ChangeRequestsPage.orsId(id).getText()).trim() === ORS.c.orsId
      ) {
        return {
          itemId: id,
          status: (await ChangeRequestsPage.status(id).getText()).trim()
        }
      }
    }
    return undefined
  }

  async function waitForItemStatus(status) {
    await browser.waitUntil(
      async () => (await operatorItem())?.status === status,
      {
        timeout: 30000,
        interval: 1000,
        timeoutMsg: `The operator's item did not become ${status}`
      }
    )
  }

  async function updateWorkItem() {
    const items = await orsWorkItemsFor({
      organisationId: ORGANISATION_ID,
      typeIds: [UPDATE_OVERSEAS_SITE_TYPE_ID]
    })
    return items.find((w) => w.orsId === ORS.c.orsId)
  }

  before(function () {
    skipUnlessMonorepoRun(this)
  })

  before(async () => {
    reportDetails(
      `Cleared organisation ${ORGANISATION_ID}`,
      await clearChangeRequests({ organisationId: ORGANISATION_ID })
    )
    await resetOverseasSites({
      organisationId: ORGANISATION_ID,
      siteIds: [ORS.c.siteId]
    })
    progress.prepared = true
    await browser.deleteCookies()
    await signInAsOperator()
    await readSeededYear({
      managePath: MANAGE_PATH,
      organisationName: ORGANISATION_NAME,
      material: MATERIAL
    })
  })

  after(async () => {
    if (!progress.prepared) {
      return
    }
    await clearChangeRequests({ organisationId: ORGANISATION_ID })
    // Approving changes the ORS for good: put it back, then drop the snapshot.
    await resetOverseasSites({
      organisationId: ORGANISATION_ID,
      siteIds: [ORS.c.siteId]
    })
    await discardOverseasSitesSnapshot(ORGANISATION_ID)
  })

  it('Operator: renames registered ORS C and submits it, with no payment page', async () => {
    await reportStep('Operator: change the name', async () => {
      await browser.url(OVERSEAS_SITES_PATH)
      await ManageOverseasSitesPage.clickAndWaitForNextPage(
        ManageOverseasSitesPage.changeSiteLink(ORS.c.siteId)
      )
      await UpdateRegisteredOrsDetailsPage.change('site-name')
      await AddOrsSiteNamePage.enterSiteName(NEW_NAME)
      await AddOrsSiteNamePage.continue()
      await waitForPath('/check-your-answers')
      await NewOrsCheckAnswersPage.continue()
      await waitForPath('/change-application')
      await expect(AccreditationRequestsPage.chargeInset).not.toExist()
    })

    await reportStep('Operator: submit', async () => {
      await AccreditationRequestsPage.continue()
      await waitForPath('/declaration')
      await SubmitApplicationPage.submitApplication()
      await waitForPath('/submitted')
    })

    const workItem = await browser.waitUntil(updateWorkItem, {
      timeout: 30000,
      timeoutMsg: 'Case management raised no update work item for ORS C'
    })
    reportDetails('Work item', workItem)
    expect(workItem.selected).toBe(false)
    expect(workItem.chargePence).toBe(0)
    progress.workItemId = workItem.id
    progress.submitted = true
  })

  it('Regulator: duly makes it, starts the assessment and queries it', async function () {
    requireStage(this, progress, 'submitted')
    await signInToCaseManagement()
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()
    // Continue review is only offered once an assessment is under way, so duly
    // make it and start the assessment ("Assign to yourself" does both once
    // it is duly made) before querying.
    await dulyMakeWorkItem({ paymentDate: null })
    await CmWorkItemPage.assignToYourself()
    await CmWorkItemPage.startQuery()
    await waitForPath('/query')
    await expect($('[data-testid="query-scope"]')).toHaveText(
      'Overseas reprocessing site'
    )
    await CmQueryPage.sendQuery({ sections: [], reason: QUERY_NOTE })
    await CmWorkItemPage.waitUntilLoaded()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.queried)
    progress.queried = true
  })

  it('Operator: renames the ORS in a response and resubmits', async function () {
    requireStage(this, progress, 'queried')
    await signInAsOperator()
    await waitForItemStatus('Queried')
    const { itemId } = await operatorItem()
    const itemPath = `${MANAGE_PATH}/change-requests/${itemId}`

    await reportStep('Operator: rename the ORS', async () => {
      await browser.url(itemPath)
      await ChangeRequestDetailPage.pageHeading.waitForDisplayed()
      await ChangeRequestDetailPage.changeRow('site-name')
      await waitForPath(`${itemPath}/site-name`)
      await AddOrsSiteNamePage.enterSiteName(CORRECTED_NAME)
      await AddOrsSiteNamePage.continue()
      await waitForPath(itemPath)
    })

    await reportStep('Operator: send the response', async () => {
      await ChangeRequestDetailPage.saveAndContinue()
      await waitForPath(`${itemPath}/declaration`)
      await SubmitApplicationPage.submitApplication()
      await waitForPath(MANAGE_PATH)
      await expect(
        ManageRegistrationAccreditationPage.successBanner
      ).toHaveText(expect.stringContaining('Application updated'))
      await waitForItemStatus('Updated')
    })
    progress.updated = true
  })

  it('Regulator: sees the response beside the update, with no charge', async function () {
    requireStage(this, progress, 'updated')
    const workItem = await updateWorkItem()
    reportDetails('Work item after the response', workItem)
    expect(workItem.chargePence).toBe(0)

    await signInToCaseManagement()
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.updated)
    await expect(
      $('[data-testid="operator-response-new-siteName"]')
    ).toHaveText(CORRECTED_NAME)
    // The name the update proposed is still shown as submitted.
    await expect($('[data-testid="update-ors-row-site-name"]')).toHaveText(
      expect.stringContaining(NEW_NAME)
    )
  })

  it('Regulator: continues the review, approves it and confirms contact', async function () {
    requireStage(this, progress, 'updated')
    await signInToCaseManagement()
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()

    await reportStep('Regulator: continue review', async () => {
      await continueReview()
    })
    await reportStep('Regulator: approve it and confirm contact', async () => {
      await approveWorkItem({ note: 'RA-856 e2e: the response is fine.' })
      await expect(CmWorkItemPage.stateTag).toHaveText(
        WORK_ITEM_STATES.approved
      )
      await confirmApplicantContact()
      await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.granted)
    })
    progress.granted = true
  })

  it('Operator: the ORS has the details as the operator corrected them', async function () {
    requireStage(this, progress, 'granted')
    await signInAsOperator()
    await browser.url(OVERSEAS_SITES_PATH)
    // Confirming contact pushes the decision in the background.
    await browser.waitUntil(
      async () =>
        (
          await ManageOverseasSitesPage.siteName(ORS.c.siteId).getText()
        ).includes(CORRECTED_NAME),
      {
        timeout: 30000,
        interval: 1000,
        timeoutMsg: 'The ORS never took the corrected name'
      }
    )
  })
})
