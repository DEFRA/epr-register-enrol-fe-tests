import { browser, expect } from '@wdio/globals'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddOrsSiteContactPage from 'page-objects/add-ors-site-contact.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import NewOrsCheckAnswersPage from 'page-objects/new-ors-check-answers.page'
import NewOrsAddToAccreditationPage from 'page-objects/new-ors-add-to-accreditation.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import UpdateOverseasSitePage from 'page-objects/update-overseas-site.page'

import {
  ADD_NEW_OVERSEAS_SITE_TYPE_ID,
  clearChangeRequests,
  discardOverseasSitesSnapshot,
  orsWorkItemsFor,
  resetOverseasSites,
  skipUnlessMonorepoRun
} from '../../helpers/monorepo.js'
import { signInAsOperator } from '../../helpers/monorepo-journey.js'
import { reportDetails } from '../../helpers/report-step.js'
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
// RA-659: an operator submits a brand-new ORS on its own. The steps up to the
// change application (AC03, check your answers, save and come back, the mix
// with adding registered ORS C, Remove) need no case management, so CI runs
// them in test/specs/ra-659-add-new-registered-ors.e2e.js. This spec keeps
// what needs the real case management services:
//
//   AC04/AC05  submit a new ORS alone: declaration, no payment page, the
//              submitted page under its submission (SUB) reference
//   AC06       the manage ORS page shows it Submitted with its own new ORS ID,
//              under the pending banner, and case management holds it as a
//              "New registered ORS" work item
//
// The run first deletes 50025's change requests (and their case management
// work items), as update-accredited-ors does, so check nobody is testing on
// 50025 by hand before running it.

const NEW_ORS = {
  siteName: 'Porto Polymers Lda',
  addressLine1: '1 Rua Nova',
  townOrCity: 'Lisbon',
  country: 'Portugal',
  coordinates: '38.7223, -9.1393',
  contactName: 'Ana Silva',
  contactEmail: 'ana.silva@example.com'
}

const NEW_SITE_ITEM_PATH = /\/new-overseas-site\/([0-9a-f-]{36})\//
const IN_YEAR_CHANGE_REFERENCE = /^IYC-ORS-\d{4}-\d{5}$/
const SUBMISSION_REFERENCE = /^SUB-\d{4}-\d{4,}$/
const ORS_ID = /^\d{3}$/

/**
 * Takes a new ORS through its steps from the manage ORS page to its check
 * your answers, each answered in full, and returns its item id.
 *
 * @param {typeof NEW_ORS} ors
 * @returns {Promise<string>}
 */
async function addNewOrs(ors) {
  await browser.url(OVERSEAS_SITES_PATH)
  await ManageOverseasSitesPage.clickAndWaitForNextPage(
    ManageOverseasSitesPage.addNewSiteButton
  )
  await waitForPath('/new-overseas-site')
  await AddOrsSiteNamePage.enterSiteName(ors.siteName)
  await AddOrsSiteNamePage.continue()
  await waitForPath('/location')
  const newItemId = NEW_SITE_ITEM_PATH.exec(await browser.getUrl())[1]
  await AddOrsSiteLocationPage.enterLocation(ors)
  await AddOrsSiteLocationPage.continue()
  await waitForPath('/contact-details')
  await AddOrsSiteContactPage.enterContactDetails({
    name: ors.contactName,
    email: ors.contactEmail
  })
  await AddOrsSiteContactPage.continue()
  await waitForPath('/recycling-operations')
  await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
  await AddOrsRecyclingOperationPage.continue()
  // RA-667: 50025 is accredited; No keeps it a new registered ORS. po9.19:
  // the question starts unanswered and must be answered.
  await waitForPath('/add-to-accreditation')
  await expect(NewOrsAddToAccreditationPage.noRadio).not.toBeSelected()
  await NewOrsAddToAccreditationPage.answer(false)
  await waitForPath('/check-your-answers')
  return newItemId
}

describe('RA-659: add a new registered ORS to the change application @monorepo', () => {
  const progress = {}

  before(function () {
    skipUnlessMonorepoRun(this)
  })

  before(async () => {
    const cleared = await clearChangeRequests({
      organisationId: ORGANISATION_ID
    })
    const { sites, ...reset } = await resetOverseasSites({
      organisationId: ORGANISATION_ID,
      siteIds: [ORS.a.siteId, ORS.b.siteId]
    })
    await discardOverseasSitesSnapshot(ORGANISATION_ID)
    reportDetails(`Cleared organisation ${ORGANISATION_ID}`, {
      ...cleared,
      ...reset,
      names: sites.map((s) => s.siteName)
    })
    await browser.deleteCookies()
    await signInAsOperator()
    await readSeededYear({
      managePath: MANAGE_PATH,
      organisationName: ORGANISATION_NAME,
      material: MATERIAL
    })
  })

  it('AC04/AC05: submits a new ORS on its own, with no payment page', async () => {
    progress.submittedItemId = await addNewOrs(NEW_ORS)
    await NewOrsCheckAnswersPage.continue()
    await waitForPath('/change-application')
    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      1
    )
    await expect(AccreditationRequestsPage.chargeInset).not.toExist()

    await AccreditationRequestsPage.continue()
    await waitForPath('/declaration')
    await SubmitApplicationPage.submitApplication()
    await waitForPath('/submitted')

    await expect(UpdateOverseasSitePage.submittedPanel).toHaveText(
      expect.stringContaining('Change application submitted')
    )
    await expect(UpdateOverseasSitePage.submittedReference).toHaveText(
      SUBMISSION_REFERENCE
    )
    await expect(UpdateOverseasSitePage.submittedNext).toHaveText(
      'A regulator will assess your application and email you when they’ve made their determination.'
    )
    await expect(UpdateOverseasSitePage.submittedNewOrs).toHaveText(
      'You can export to a new overseas reprocessing site now, but cannot issue PERNs for waste sent to it until it has been approved and added to your accreditation.'
    )
    progress.submitted = true
  })

  it('AC06: shows it Submitted with its new ORS ID, as a "New registered ORS" case', async function () {
    requireStage(this, progress, 'submitted')
    await browser.url(OVERSEAS_SITES_PATH)
    const rowId = ManageOverseasSitesPage.newSiteRowId(progress.submittedItemId)

    await expect(ManageOverseasSitesPage.siteName(rowId)).toHaveText(
      NEW_ORS.siteName
    )
    // RA-876: no ORS status until granted, so Status is "-"; nothing is owed,
    // so its one action is "View change application", to the In-year change
    // applications list filtered to its reference.
    await expect(ManageOverseasSitesPage.orsStatusEmpty(rowId)).toHaveText('-')
    await expect(ManageOverseasSitesPage.payRequestLink(rowId)).not.toExist()
    await expect(
      ManageOverseasSitesPage.viewRequestLink(rowId)
    ).toHaveAttribute(
      'href',
      expect.stringMatching(/\/change-requests\?reference=.+$/)
    )
    await expect(ManageOverseasSitesPage.siteOrsId(rowId)).toHaveText(ORS_ID)
    const orsId = await ManageOverseasSitesPage.siteOrsId(rowId).getText()
    // AC02: its own ID, not one of the seeded ORSs'.
    expect(Object.values(ORS).map((site) => site.orsId)).not.toContain(orsId)
    // RA-492 AC09: nothing is owed or in a draft, so the pending banner shows,
    // in the singular, for the new ORS.
    await expect(ManageOverseasSitesPage.pendingChangeBanner).toHaveText(
      expect.stringContaining(
        'Your in-year change application is being assessed by your regulator. You will not be able to apply for any other changes to this overseas reprocessing site until they make their determination.'
      )
    )

    // Case management may record the submission after the operator's page
    // has moved on, so wait for the work item rather than read it once.
    const workItem = await browser.waitUntil(
      async () =>
        (
          await orsWorkItemsFor({
            organisationId: ORGANISATION_ID,
            typeIds: [ADD_NEW_OVERSEAS_SITE_TYPE_ID]
          })
        ).find((w) => w.orsId === orsId),
      {
        timeout: 30000,
        timeoutMsg: `Case management raised no work item for ORS ${orsId}`
      }
    )
    reportDetails('New registered ORS work item', workItem)
    expect(workItem.typeId).toBe(ADD_NEW_OVERSEAS_SITE_TYPE_ID)
    expect(workItem.stateId).toBe('submitted')
    expect(workItem.selected).toBe(false)
    expect(workItem.chargePence).toBe(0)
    expect(workItem.applicationReference).toMatch(IN_YEAR_CHANGE_REFERENCE)
  })
})
