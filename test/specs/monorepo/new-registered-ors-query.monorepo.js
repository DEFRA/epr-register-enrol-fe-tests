import { browser, expect } from '@wdio/globals'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddOrsSiteContactPage from 'page-objects/add-ors-site-contact.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import CmQueryPage from 'page-objects/cm-query.page'
import CmWorkItemPage from 'page-objects/cm-work-item.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import NewOrsCheckAnswersPage from 'page-objects/new-ors-check-answers.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'

import {
  WORK_ITEM_STATES,
  signInToCaseManagement
} from '../../helpers/case-management-journey.js'
import {
  ADD_NEW_OVERSEAS_SITE_TYPE_ID,
  changeRequestItemStatusFor,
  clearChangeRequestsForSites,
  orsWorkItemsFor,
  skipUnlessMonorepoRun
} from '../../helpers/monorepo.js'
import { signInAsOperator } from '../../helpers/monorepo-journey.js'
import { reportDetails, reportStep } from '../../helpers/report-step.js'
import { requireStage } from '../../helpers/require-stage.js'
import { waitForPath } from '../../helpers/wait-for-url.js'
import { MANAGE_PATH } from '../../fixtures/registration-only-org.js'

// Runs only against the DEFRA/epr-register-enrol monorepo's local stack:
// npm run test:monorepo (wdio.monorepo.conf.js). Never in CI.
//
// RA-667 (task 014): a New registered ORS can be queried, and a
// registration-only operator can answer it. A new ORS isn't on any
// accreditation, so the response changes the request item's own answers, on
// the registration's routes; there is no BES part.
//
//   1 operator    (org 50021, registration only) adds a new ORS, Faro, and
//                 submits it; no charge, no payment page
//   2 regulator   queries the New registered ORS before duly making it (a
//                 reason only: an ORS query with no BES part)
//   3 operator    renames the ORS and resubmits
//   4 regulator   sees the item Updated with the operator response, and no
//                 charge
//
// 50021's dev-seeded change requests are read by other specs, so the run
// deletes only the change request holding this spec's ORS (and its work item)
// before and after. Continue review and approval after the response are
// covered by management-be's AddNewOverseasSiteQueryEndpointTests.

const ORGANISATION_ID = '50021'
const OVERSEAS_SITES_PATH = `${MANAGE_PATH}/overseas-sites`
const FARO = {
  siteName: 'Faro Queried Polymers Lda',
  addressLine1: '3 Rua do Mar',
  townOrCity: 'Faro',
  country: 'Portugal',
  coordinates: '37.0194, -7.9322',
  contactName: 'Rui Costa',
  contactEmail: 'rui.costa@example.com'
}
const CORRECTED_NAME = 'Faro Recycling Lda'
const QUERY_NOTE = 'Please confirm the name of the site.'
const NEW_SITE_ITEM_PATH = /\/new-overseas-site\/([0-9a-f-]{36})\//

describe('RA-667: querying a New registered ORS for a registration-only operator @monorepo', () => {
  const progress = {}
  const clear = () =>
    clearChangeRequestsForSites({
      organisationId: ORGANISATION_ID,
      siteNames: [FARO.siteName, CORRECTED_NAME]
    })

  async function newRegisteredWorkItem() {
    const workItems = await orsWorkItemsFor({
      organisationId: ORGANISATION_ID,
      typeIds: [ADD_NEW_OVERSEAS_SITE_TYPE_ID]
    })
    return workItems.find((w) => w.id === progress.workItemId)
  }

  async function waitForItemStatus(siteName, status) {
    await browser.waitUntil(
      async () =>
        (await changeRequestItemStatusFor({
          organisationId: ORGANISATION_ID,
          siteName
        })) === status,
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
    reportDetails(
      `Cleared ${FARO.siteName} from ${ORGANISATION_ID}`,
      await clear()
    )
    progress.prepared = true
    await browser.deleteCookies()
    await signInAsOperator()
  })

  after(async () => {
    if (!progress.prepared) {
      return
    }
    await clear()
  })

  it('Operator: adds a new ORS to the registration and submits it', async () => {
    await reportStep('Operator: the new ORS steps', async () => {
      await browser.url(OVERSEAS_SITES_PATH)
      await ManageOverseasSitesPage.clickAndWaitForNextPage(
        ManageOverseasSitesPage.addNewSiteButton
      )
      await waitForPath('/new-overseas-site')
      await AddOrsSiteNamePage.enterSiteName(FARO.siteName)
      await AddOrsSiteNamePage.continue()
      await waitForPath('/location')
      progress.itemId = NEW_SITE_ITEM_PATH.exec(await browser.getUrl())[1]
      await AddOrsSiteLocationPage.enterLocation(FARO)
      await AddOrsSiteLocationPage.continue()
      await waitForPath('/contact-details')
      await AddOrsSiteContactPage.enterContactDetails({
        name: FARO.contactName,
        email: FARO.contactEmail
      })
      await AddOrsSiteContactPage.continue()
      await waitForPath('/recycling-operations')
      await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
      await AddOrsRecyclingOperationPage.continue()
      // No accreditation, so no add-to-accreditation question.
      await waitForPath('/check-your-answers')
    })

    await reportStep('Operator: submit, with no payment page', async () => {
      await NewOrsCheckAnswersPage.continue()
      await waitForPath('/change-application')
      await AccreditationRequestsPage.continue()
      await waitForPath('/declaration')
      await SubmitApplicationPage.submitApplication()
      await waitForPath('/submitted')
    })

    const workItem = await browser.waitUntil(
      async () =>
        (
          await orsWorkItemsFor({
            organisationId: ORGANISATION_ID,
            typeIds: [ADD_NEW_OVERSEAS_SITE_TYPE_ID]
          })
        ).find((w) => w.stateId === 'submitted' && w.selected === false),
      {
        timeout: 30000,
        timeoutMsg: 'Case management raised no New registered ORS work item'
      }
    )
    reportDetails('Work item', workItem)
    expect(workItem.chargePence).toBe(0)
    progress.workItemId = workItem.id
    progress.submitted = true
  })

  it('Regulator: queries the New registered ORS before duly making it', async function () {
    requireStage(this, progress, 'submitted')
    await signInToCaseManagement()
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()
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

  it('Operator: renames the ORS and resubmits', async function () {
    requireStage(this, progress, 'queried')
    const itemPath = `${MANAGE_PATH}/change-requests/${progress.itemId}`
    await signInAsOperator()
    await waitForItemStatus(FARO.siteName, 'Queried')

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
      await waitForItemStatus(CORRECTED_NAME, 'Updated')
    })
    progress.updated = true
  })

  it('Regulator: sees the response on the Updated work item, with no charge', async function () {
    requireStage(this, progress, 'updated')
    const workItem = await newRegisteredWorkItem()
    reportDetails('Work item after the response', workItem)
    expect(workItem.chargePence).toBe(0)

    await signInToCaseManagement()
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.updated)
    await expect(
      $('[data-testid="operator-response-new-siteName"]')
    ).toHaveText(CORRECTED_NAME)
    await expect($('[data-testid="operator-response-bes-files"]')).not.toExist()
  })
})
