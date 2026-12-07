import { browser, expect } from '@wdio/globals'
import AddInterimSiteSiteNamePage from 'page-objects/add-interim-site-site-name.page'
import AddToAccreditationPage from 'page-objects/add-to-accreditation.page'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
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
  signInToCaseManagement
} from '../../helpers/case-management-journey.js'
import { getAccreditationChanges } from '../../helpers/case-management.js'
import {
  clearChangeRequests,
  discardOverseasSitesSnapshot,
  orsWorkItemsFor,
  resetOverseasSites,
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
  ORS,
  OVERSEAS_SITES_PATH,
  accreditationApplicationId
} from '../../fixtures/in-year-update-org.js'

// Runs only against the DEFRA/epr-register-enrol monorepo's local stack:
// npm run test:monorepo (wdio.monorepo.conf.js). Never in CI.
//
// RA-667 (task 008): a query response (RA-698) can answer an interim site the
// request adds, as well as the ORS's own ones.
//
//   1 operator    adds org 50025's registered ORS C to the accreditation with
//                 a new interim site, Namur Depot, and submits and pays
//   2 regulator   queries the add-ORS work item
//   3 operator    sees Namur Depot on the queried item with a Change link;
//                 its summary has no Change for country or recycling
//                 operations; renames it Namur Hub and resubmits
//   4 regulator   sees the item Updated; its payload's added interim site is
//                 Namur Hub, and the operator response names it
//
// The run first deletes 50025's change requests and the case management work
// items they raised, and restores C if a killed run left it changed; the after
// hook does the same. Nothing is approved: the grant creating the corrected
// site is covered by the backend's ChangeRequestGrantDualWriteTests.

const ADDED = { siteName: 'Namur Depot', country: 'Belgium', codes: ['R13'] }
const CORRECTED_NAME = 'Namur Hub'
const QUERY_NOTE = 'Please confirm the name of the new interim site.'

describe('RA-667: answering a query on an interim site the add-ORS request adds @monorepo', () => {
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

  before(function () {
    skipUnlessMonorepoRun(this)
  })

  before(async () => {
    const cleared = await clearChangeRequests({
      organisationId: ORGANISATION_ID
    })
    const reset = await resetOverseasSites({
      organisationId: ORGANISATION_ID,
      siteIds: [ORS.c.siteId]
    })
    progress.prepared = true
    reportDetails(`Prepared organisation ${ORGANISATION_ID}`, {
      ...cleared,
      snapshot: reset.snapshot
    })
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
    await InterimSitesSection.newInterimSite(ADDED)
    await waitForPath(`/add/${ORS.c.siteId}`)

    await AddToAccreditationPage.continue()
    await waitForPath('/change-application')
    await AccreditationRequestsPage.continue()
    await waitForPath('/declaration')
    await SubmitApplicationPage.submitApplication()
    await waitForPath('/pay')
    await PayPage.payByBankTransfer(PAYMENT_OPTIONS.cardOrBankTransfer)
    await waitForPath('/bank-transfer')

    const [workItem] = await orsWorkItemsFor({
      organisationId: ORGANISATION_ID
    })
    reportDetails('Work item', workItem)
    expect(workItem.addedInterimSiteNames).toEqual([ADDED.siteName])
    progress.workItemId = workItem.id
    const { requests } = await getAccreditationChanges(
      ORGANISATION_ID,
      progress.applicationId
    )
    progress.itemId = requests
      .flatMap((r) => r.sites)
      .find((s) => s.siteId === ORS.c.siteId)?.itemId
    expect(progress.itemId).toBeTruthy()
    progress.submitted = true
  })

  it('Regulator: queries the add-ORS work item', async function () {
    requireStage(this, progress, 'submitted')
    await signInToCaseManagement()
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()
    await CmWorkItemPage.startQuery()
    await waitForPath('/query')
    await CmQueryPage.sendQuery({ sections: [], reason: QUERY_NOTE })
    await CmWorkItemPage.waitUntilLoaded()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.queried)
    progress.queried = true
  })

  it('Operator: renames the added interim site, whose country and recycling operations are locked, and resubmits', async function () {
    requireStage(this, progress, 'queried')
    const itemPath = `${MANAGE_PATH}/change-requests/${progress.itemId}`
    await signInAsOperator()
    await waitForItemStatus(progress.itemId, 'Queried')

    const added = (await backendItem(progress.itemId)).query.interimSites.find(
      (interim) => interim.changeId
    )
    reportDetails('Added interim site on the query', added)
    expect(added.lockedFields).toEqual(['country', 'operationCodes'])
    const interimPath = `${itemPath}/interim-sites/${added.changeId}`

    await reportStep('Operator: open the added interim site', async () => {
      await browser.url(itemPath)
      await ChangeRequestDetailPage.pageHeading.waitForDisplayed()
      await expect(
        ChangeRequestDetailPage.interimChangeLink(added.changeId)
      ).toBeDisplayed()
      await ChangeRequestDetailPage.changeInterimSite(added.changeId)
      await waitForPath(interimPath)
      await expect(
        ChangeRequestDetailPage.interimRowChange('country')
      ).not.toBeExisting()
      await expect(
        ChangeRequestDetailPage.interimRowChange('operation-codes')
      ).not.toBeExisting()
    })

    await reportStep('Operator: rename it', async () => {
      await ChangeRequestDetailPage.changeInterimRow('site-name')
      await waitForPath(`${interimPath}/site-name`)
      await AddInterimSiteSiteNamePage.enterSiteName(CORRECTED_NAME)
      await AddInterimSiteSiteNamePage.continue()
      await waitForPath(interimPath)
      await expect($('main')).toHaveText(
        expect.stringContaining(CORRECTED_NAME)
      )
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

  it('Regulator: sees the corrected interim site on the Updated work item', async function () {
    requireStage(this, progress, 'updated')
    const [workItem] = await orsWorkItemsFor({
      organisationId: ORGANISATION_ID
    })
    reportDetails('Work item after the response', workItem)
    expect(workItem.addedInterimSiteNames).toEqual([CORRECTED_NAME])

    await signInToCaseManagement()
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.updated)
    await expect(
      $('[data-testid="operator-response-interim-site"]')
    ).toHaveText(`New interim site: ${CORRECTED_NAME}`)
  })
})
