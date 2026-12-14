import { browser, expect } from '@wdio/globals'
import AddInterimSiteSiteNamePage from 'page-objects/add-interim-site-site-name.page'
import AddOrsBaselCodesPage from 'page-objects/add-ors-basel-codes.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddOrsRepatriatedLoadsPage from 'page-objects/add-ors-repatriated-loads.page'
import AddOrsSiteContactPage from 'page-objects/add-ors-site-contact.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import CmQueryPage from 'page-objects/cm-query.page'
import CmWorkItemPage from 'page-objects/cm-work-item.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import NewOrsAddToAccreditationPage from 'page-objects/new-ors-add-to-accreditation.page'
import NewOrsCheckAnswersPage from 'page-objects/new-ors-check-answers.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import PayPage, { PAYMENT_OPTIONS } from 'page-objects/pay.page'
// Check your answers' interim section is the update page's, with the same
// test ids, so its interim methods drive both.
import InterimSitesSection from 'page-objects/update-overseas-site.page'

import {
  WORK_ITEM_STATES,
  signInToCaseManagement
} from '../../helpers/case-management-journey.js'
import { getAccreditationChanges } from '../../helpers/case-management.js'
import {
  ADD_NEW_OVERSEAS_SITE_TYPE_ID,
  clearChangeRequests,
  orsWorkItemsFor,
  skipUnlessMonorepoRun
} from '../../helpers/monorepo.js'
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
  OVERSEAS_SITES_PATH,
  accreditationApplicationId
} from '../../fixtures/in-year-update-org.js'

// Runs only against the DEFRA/epr-register-enrol monorepo's local stack:
// npm run test:monorepo (wdio.monorepo.conf.js). Never in CI.
//
// RA-667 (task 013): a New approved ORS can be queried, with RA-698's rules.
// A new ORS isn't on the accreditation until it is granted, so the operator's
// response changes the request item's own answers, on the registration's
// routes.
//
//   1 operator    adds a new ORS, Lisbon, to the accreditation (Yes), with an
//                 interim site, Vigo Depot, and submits and pays £328.00;
//                 the ORS list shows it Submitted (task 015)
//   2 regulator   queries the New approved ORS work item before duly making it
//                 (a reason only: the combined ORS and BES query)
//   3 operator    renames the ORS and its interim site and resubmits; no
//                 charge is added
//   4 regulator   sees the item Updated, its payload corrected, and the
//                 operator response listing the changes
//
// The run first deletes 50025's change requests and the case management work
// items they raised; the after hook does the same, so check nobody is testing
// on 50025 by hand before running it. Approval after continue review is
// covered by management-be's AddNewOverseasSiteQueryEndpointTests and the
// backend's ChangeRequestNewSiteGrantDualWriteTests.

const LISBON = {
  siteName: 'Lisbon Queried Plastics Lda',
  addressLine1: '1 Rua Nova',
  townOrCity: 'Lisbon',
  country: 'Portugal',
  coordinates: '38.7223, -9.1393',
  contactName: 'Ana Silva',
  contactEmail: 'ana.silva@example.com'
}
const INTERIM = { siteName: 'Vigo Depot', country: 'Spain', codes: ['R13'] }
const CORRECTED = {
  siteName: 'Lisbon Recycling Lda',
  interimSiteName: 'Vigo Hub'
}
const QUERY_NOTE = 'Please confirm the names of the site and its interim site.'
const NEW_SITE_ITEM_PATH = /\/new-overseas-site\/([0-9a-f-]{36})\//

describe('RA-667: querying a New approved ORS @monorepo', () => {
  const progress = {}

  async function backendItem(itemId) {
    const { requests } = await getAccreditationChanges(
      ORGANISATION_ID,
      progress.applicationId
    )
    return requests.flatMap((r) => r.sites).find((s) => s.itemId === itemId)
  }

  async function waitForItemStatus(itemId, status) {
    await browser.waitUntil(
      async () => (await backendItem(itemId))?.status === status,
      {
        timeout: 30000,
        interval: 1000,
        timeoutMsg: `The operator backend's item did not become ${status}`
      }
    )
  }

  async function newApprovedWorkItem() {
    const [workItem] = await orsWorkItemsFor({
      organisationId: ORGANISATION_ID,
      typeIds: [ADD_NEW_OVERSEAS_SITE_TYPE_ID]
    })
    return workItem
  }

  before(function () {
    skipUnlessMonorepoRun(this)
  })

  before(async () => {
    reportDetails(
      `Cleared organisation ${ORGANISATION_ID}`,
      await clearChangeRequests({ organisationId: ORGANISATION_ID })
    )
    progress.prepared = true
    await browser.deleteCookies()
    await signInAsOperator()
  })

  after(async () => {
    if (!progress.prepared) {
      return
    }
    await clearChangeRequests({ organisationId: ORGANISATION_ID })
  })

  it('Operator: adds a new approved ORS with an interim site and submits and pays', async () => {
    const year = await readSeededYear({
      managePath: MANAGE_PATH,
      organisationName: ORGANISATION_NAME,
      material: MATERIAL
    })
    progress.applicationId = accreditationApplicationId(year)

    await reportStep('Operator: the new ORS steps and Yes', async () => {
      await browser.url(OVERSEAS_SITES_PATH)
      await ManageOverseasSitesPage.clickAndWaitForNextPage(
        ManageOverseasSitesPage.addNewSiteButton
      )
      await waitForPath('/new-overseas-site')
      await AddOrsSiteNamePage.enterSiteName(LISBON.siteName)
      await AddOrsSiteNamePage.continue()
      await waitForPath('/location')
      progress.itemId = NEW_SITE_ITEM_PATH.exec(await browser.getUrl())[1]
      await AddOrsSiteLocationPage.enterLocation(LISBON)
      await AddOrsSiteLocationPage.continue()
      await waitForPath('/contact-details')
      await AddOrsSiteContactPage.enterContactDetails({
        name: LISBON.contactName,
        email: LISBON.contactEmail
      })
      await AddOrsSiteContactPage.continue()
      await waitForPath('/recycling-operations')
      await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
      await AddOrsRecyclingOperationPage.continue()
      await waitForPath('/add-to-accreditation')
      await NewOrsAddToAccreditationPage.answer(true)
      await waitForPath('/basel-codes')
      await AddOrsBaselCodesPage.enterCodes(['B3011'])
      await AddOrsBaselCodesPage.continue()
      await waitForPath('/rejected-loads')
      await AddOrsRepatriatedLoadsPage.enterDescription(
        'Returned to the UK by the original carrier.'
      )
      await AddOrsRepatriatedLoadsPage.continue()
      await waitForPath('/check-your-answers')
      await InterimSitesSection.newInterimSite(INTERIM)
      await waitForPath('/check-your-answers')
    })

    await reportStep('Operator: submit and pay', async () => {
      await NewOrsCheckAnswersPage.continue()
      await waitForPath('/change-application')
      await AccreditationRequestsPage.continue()
      await waitForPath('/declaration')
      await SubmitApplicationPage.submitApplication()
      await waitForPath('/pay')
      await PayPage.payByBankTransfer(PAYMENT_OPTIONS.cardOrBankTransfer)
      await waitForPath('/bank-transfer')
    })

    await reportStep(
      'Operator: the ORS list shows it, still to pay for',
      async () => {
        // RA-667 AC10: not registered or approved until granted, so its Status
        // is "-" (RA-876). A bank transfer choice records no payment, so it
        // offers "View and pay".
        await browser.url(OVERSEAS_SITES_PATH)
        await expect(
          ManageOverseasSitesPage.orsStatusEmpty(`new-${progress.itemId}`)
        ).toHaveText('-')
        await expect(
          ManageOverseasSitesPage.payRequestLink(`new-${progress.itemId}`)
        ).toExist()
        await expect(
          ManageOverseasSitesPage.orsStatusTag(`new-${progress.itemId}`)
        ).not.toExist()
      }
    )

    const workItem = await newApprovedWorkItem()
    reportDetails('Work item', workItem)
    expect(workItem.selected).toBe(true)
    expect(workItem.chargePence).toBe(32800)
    expect(workItem.addedInterimSiteNames).toEqual([INTERIM.siteName])
    progress.workItemId = workItem.id
    progress.submitted = true
  })

  it('Regulator: queries the New approved ORS before duly making it', async function () {
    requireStage(this, progress, 'submitted')
    await signInToCaseManagement()
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()
    await CmWorkItemPage.startQuery()
    await waitForPath('/query')
    await expect($('[data-testid="query-scope"]')).toHaveText(
      'Overseas reprocessing site and BES evidence'
    )
    await CmQueryPage.sendQuery({ sections: [], reason: QUERY_NOTE })
    await CmWorkItemPage.waitUntilLoaded()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.queried)
    progress.queried = true
  })

  it('Operator: renames the ORS and its interim site and resubmits', async function () {
    requireStage(this, progress, 'queried')
    const itemPath = `${MANAGE_PATH}/change-requests/${progress.itemId}`
    await signInAsOperator()
    await waitForItemStatus(progress.itemId, 'Queried')
    const queried = await backendItem(progress.itemId)
    reportDetails('Query on the item', queried.query)
    expect(queried.query.lockedFields).toEqual(
      expect.arrayContaining([
        'country',
        'coordinates',
        'operationCodes',
        'baselCodes',
        'conditionsOfExport'
      ])
    )
    const added = queried.query.interimSites.find((interim) => interim.changeId)

    await reportStep('Operator: rename the ORS', async () => {
      await browser.url(itemPath)
      await ChangeRequestDetailPage.pageHeading.waitForDisplayed()
      await ChangeRequestDetailPage.changeRow('site-name')
      await waitForPath(`${itemPath}/site-name`)
      await AddOrsSiteNamePage.enterSiteName(CORRECTED.siteName)
      await AddOrsSiteNamePage.continue()
      await waitForPath(itemPath)
    })

    await reportStep('Operator: rename the interim site', async () => {
      const interimPath = `${itemPath}/interim-sites/${added.changeId}`
      await ChangeRequestDetailPage.changeInterimSite(added.changeId)
      await waitForPath(interimPath)
      await ChangeRequestDetailPage.changeInterimRow('site-name')
      await waitForPath(`${interimPath}/site-name`)
      await AddInterimSiteSiteNamePage.enterSiteName(CORRECTED.interimSiteName)
      await AddInterimSiteSiteNamePage.continue()
      await waitForPath(interimPath)
    })

    await reportStep('Operator: send the response', async () => {
      await browser.url(itemPath)
      await ChangeRequestDetailPage.saveAndContinue()
      await waitForPath(`${itemPath}/declaration`)
      await SubmitApplicationPage.submitApplication()
      await waitForPath(MANAGE_PATH)
      await expect(
        ManageRegistrationAccreditationPage.successBanner
      ).toHaveText(expect.stringContaining('Application updated'))
      expect((await backendItem(progress.itemId)).status).toBe('Updated')
    })
    progress.updated = true
  })

  it('Regulator: sees the response on the Updated work item, with no new charge', async function () {
    requireStage(this, progress, 'updated')
    const workItem = await newApprovedWorkItem()
    reportDetails('Work item after the response', workItem)
    expect(workItem.chargePence).toBe(32800)
    expect(workItem.addedInterimSiteNames).toEqual([CORRECTED.interimSiteName])

    await signInToCaseManagement()
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.updated)
    await expect(
      $('[data-testid="operator-response-new-siteName"]')
    ).toHaveText(CORRECTED.siteName)
    await expect(
      $('[data-testid="operator-response-interim-site"]')
    ).toHaveText(`New interim site: ${CORRECTED.interimSiteName}`)
  })
})
