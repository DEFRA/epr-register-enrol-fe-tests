import { browser, expect } from '@wdio/globals'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsBaselCodesPage from 'page-objects/add-ors-basel-codes.page'
import AddOrsRepatriatedLoadsPage from 'page-objects/add-ors-repatriated-loads.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddOrsSiteContactPage from 'page-objects/add-ors-site-contact.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import AddToAccreditationPage from 'page-objects/add-to-accreditation.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import NewOrsCheckAnswersPage from 'page-objects/new-ors-check-answers.page'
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
// RA-659 tasks 004 and 005: an operator adds a brand-new ORS to their
// registration and submits it. Org 50025 is accredited, so the new ORS sits in
// the same draft as adding registered ORS C to the accreditation.
//
//   1 AC03  the steps from the manage ORS page's "Add a new overseas
//           reprocessing site": name, location, contact, recycling
//           operations, Basel/OECD codes and rejected or returned loads (user,
//           2026-12-03: every detail re-accreditation's add-ORS takes; Plastic
//           has no conditions of export), each refusing what is missing
//   2       check your answers, changing the contact email from it, and
//           adding an interim site
//   3       the change application lists it as "New registered ORS", charge
//           "-", and nothing to pay
//   4       save and come back: the manage ORS page lists it In progress, and
//           its View opens its answers
//   5       add registered C: C is charged, the new ORS still "-"
//   6       remove the new ORS: C stays
//   7 AC04/AC05  submit another new ORS alone: declaration, no payment page,
//           the submitted page under its IYC-ORS reference
//   8 AC06  the manage ORS page shows it Pending with its new ORS ID, and case
//           management holds it as a "New registered ORS" work item
//
// The run first deletes 50025's change requests (and their case management
// work items), as update-accredited-ors does, so check nobody is testing on
// 50025 by hand before running it.

const NEW_ORS = {
  siteName: 'Lisbon Plastics Lda',
  addressLine1: '1 Rua Nova',
  townOrCity: 'Lisbon',
  country: 'Portugal',
  coordinates: '38.7223, -9.1393',
  contactName: 'Ana Silva',
  contactEmail: 'ana.silva@example.com',
  baselCode: 'B3011',
  repatriatedLoads: 'Returned to the UK by sea.'
}

const INTERIM_SITE = {
  siteName: 'Vigo Transfer SL',
  country: 'Spain',
  codes: ['R13']
}

const NEW_SITE_ITEM_PATH = /\/new-overseas-site\/([0-9a-f-]{36})\//
const IN_YEAR_CHANGE_REFERENCE = /^IYC-ORS-\d{4}-\d{5}$/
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
  await waitForPath('/basel-convention-and-oecd-code')
  await AddOrsBaselCodesPage.enterCodes([ors.baselCode])
  await AddOrsBaselCodesPage.continue()
  await waitForPath('/repatriated-loads')
  await AddOrsRepatriatedLoadsPage.enterDescription(ors.repatriatedLoads)
  await AddOrsRepatriatedLoadsPage.continue()
  await waitForPath('/check-your-answers')
  return newItemId
}

describe('RA-659: add a new registered ORS to the change application @monorepo', () => {
  const progress = {}
  let itemId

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

  it('AC03: takes the new ORS through its steps, refusing what is missing', async () => {
    await browser.url(OVERSEAS_SITES_PATH)
    await ManageOverseasSitesPage.clickAndWaitForNextPage(
      ManageOverseasSitesPage.addNewSiteButton
    )
    await waitForPath('/new-overseas-site')

    await reportStep('Name', async () => {
      await AddOrsSiteNamePage.continue()
      await expect(AddOrsSiteNamePage.errorSummary).toHaveText(
        expect.stringContaining('Enter the site name')
      )
      await AddOrsSiteNamePage.enterSiteName(NEW_ORS.siteName)
      await AddOrsSiteNamePage.continue()
      await waitForPath('/location')
      itemId = NEW_SITE_ITEM_PATH.exec(await browser.getUrl())[1]
    })

    await reportStep('Location', async () => {
      await AddOrsSiteLocationPage.enterLocation({
        addressLine1: NEW_ORS.addressLine1,
        townOrCity: NEW_ORS.townOrCity,
        country: NEW_ORS.country
      })
      await AddOrsSiteLocationPage.continue()
      await expect(AddOrsSiteLocationPage.errorSummary).toHaveText(
        expect.stringContaining('Enter the coordinates')
      )
      await AddOrsSiteLocationPage.coordinatesInput.setValue(
        NEW_ORS.coordinates
      )
      await AddOrsSiteLocationPage.continue()
      await waitForPath('/contact-details')
    })

    await reportStep('Contact', async () => {
      await AddOrsSiteContactPage.enterContactDetails({
        name: NEW_ORS.contactName,
        email: 'not-an-email'
      })
      await AddOrsSiteContactPage.continue()
      await expect(AddOrsSiteContactPage.errorSummary).toBeDisplayed()
      await AddOrsSiteContactPage.contactEmailInput.setValue(
        NEW_ORS.contactEmail
      )
      await AddOrsSiteContactPage.continue()
      await waitForPath('/recycling-operations')
    })

    await reportStep('Recycling operations', async () => {
      await AddOrsRecyclingOperationPage.continue()
      await expect(AddOrsRecyclingOperationPage.errorSummary).toBeDisplayed()
      await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
      await AddOrsRecyclingOperationPage.continue()
      await waitForPath('/basel-convention-and-oecd-code')
    })

    await reportStep('Basel/OECD codes', async () => {
      await AddOrsBaselCodesPage.continue()
      await expect(AddOrsBaselCodesPage.errorSummary).toBeDisplayed()
      await AddOrsBaselCodesPage.enterCodes([NEW_ORS.baselCode])
      await AddOrsBaselCodesPage.continue()
      await waitForPath('/repatriated-loads')
    })

    await reportStep('Rejected or returned loads', async () => {
      await AddOrsRepatriatedLoadsPage.continue()
      await expect(AddOrsRepatriatedLoadsPage.errorSummary).toBeDisplayed()
      await AddOrsRepatriatedLoadsPage.enterDescription(
        NEW_ORS.repatriatedLoads
      )
      await AddOrsRepatriatedLoadsPage.continue()
      await waitForPath('/check-your-answers')
    })
    progress.steps = true
  })

  it('checks the answers and changes one from there', async function () {
    requireStage(this, progress, 'steps')
    await expect(NewOrsCheckAnswersPage.rowValue('site-name')).toHaveText(
      NEW_ORS.siteName
    )
    await expect(NewOrsCheckAnswersPage.rowValue('location')).toHaveText(
      `${NEW_ORS.addressLine1}, ${NEW_ORS.townOrCity}, ${NEW_ORS.country}`
    )
    await expect(NewOrsCheckAnswersPage.rowValue('contact-phone')).toHaveText(
      'Not provided'
    )
    await expect(NewOrsCheckAnswersPage.rowValue('basel-codes')).toHaveText(
      NEW_ORS.baselCode
    )
    await expect(
      NewOrsCheckAnswersPage.rowValue('repatriated-loads')
    ).toHaveText(NEW_ORS.repatriatedLoads)
    await expect(
      NewOrsCheckAnswersPage.rowValue('conditions-of-export')
    ).not.toExist()

    await NewOrsCheckAnswersPage.change('contact-email')
    await waitForPath('/contact-details')
    await AddOrsSiteContactPage.contactEmailInput.setValue(
      'ana@lisbon.example.com'
    )
    await AddOrsSiteContactPage.continue()
    await waitForPath('/check-your-answers')
    await expect(NewOrsCheckAnswersPage.rowValue('contact-email')).toHaveText(
      'ana@lisbon.example.com'
    )

    await reportStep('Interim site', async () => {
      await UpdateOverseasSitePage.newInterimSite(INTERIM_SITE)
      await waitForPath('/check-your-answers')
      await expect(
        UpdateOverseasSitePage.interimLine('interim-site-0')
      ).toHaveText('Vigo Transfer SL, Spain, R13')
    })
    progress.answers = true
  })

  it('lists it on the change application as "New registered ORS", with nothing to pay', async function () {
    requireStage(this, progress, 'answers')
    await NewOrsCheckAnswersPage.continue()
    await waitForPath('/change-application')

    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      1
    )
    await expect(AccreditationRequestsPage.requestType(itemId)).toHaveText(
      'New registered ORS'
    )
    await expect(AccreditationRequestsPage.requestCharge(itemId)).toHaveText(
      '-'
    )
    await expect(AccreditationRequestsPage.chargeInset).not.toExist()
    progress.listed = true
  })

  it('save and come back: the manage ORS page lists it In progress', async function () {
    requireStage(this, progress, 'listed')
    await browser.url(OVERSEAS_SITES_PATH)
    const rowId = ManageOverseasSitesPage.newSiteRowId(itemId)

    await expect(ManageOverseasSitesPage.siteName(rowId)).toHaveText(
      NEW_ORS.siteName
    )
    await expect(ManageOverseasSitesPage.siteStatusTag(rowId)).toHaveText(
      'In progress'
    )
    await ManageOverseasSitesPage.clickAndWaitForNextPage(
      ManageOverseasSitesPage.viewRequestLink(rowId)
    )
    await waitForPath(`/new-overseas-site/${itemId}/check-your-answers`)
    progress.cameBack = true
  })

  it('sits in the same change application as adding a registered ORS to the accreditation', async function () {
    requireStage(this, progress, 'cameBack')
    await browser.url(OVERSEAS_SITES_PATH)
    await ManageOverseasSitesPage.addToAccreditation(ORS.c.siteId)
    await waitForPath(`/add/${ORS.c.siteId}`)
    await AddToAccreditationPage.continue()
    await waitForPath('/change-application')

    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      2
    )
    await expect(AccreditationRequestsPage.requestType(ORS.c.orsId)).toHaveText(
      'Add registered ORS to accreditation'
    )
    await expect(AccreditationRequestsPage.requestCharge(itemId)).toHaveText(
      '-'
    )
    await expect(AccreditationRequestsPage.chargeCount).toHaveText(
      'Number of overseas reprocessing sites: 1'
    )
    progress.mixed = true
  })

  it('removes the new ORS, leaving C', async function () {
    requireStage(this, progress, 'mixed')
    await AccreditationRequestsPage.removeRequest(itemId)
    await waitForPath('/change-application')

    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      1
    )
    await expect(AccreditationRequestsPage.requestRow(ORS.c.orsId)).toExist()
    progress.removed = true
  })

  it('AC04/AC05: submits a new ORS on its own, with no payment page', async function () {
    requireStage(this, progress, 'removed')
    // Adding C to the accreditation has no Remove on the change application:
    // its own page's Cancel takes it out of the request.
    await AccreditationRequestsPage.clickAndWaitForNextPage(
      AccreditationRequestsPage.requestViewLink(ORS.c.orsId)
    )
    await waitForPath(`/add/${ORS.c.siteId}`)
    await AddToAccreditationPage.clickAndWaitForNextPage(
      AddToAccreditationPage.cancelLink
    )
    await waitForPath('/overseas-sites')

    progress.submittedItemId = await addNewOrs({
      ...NEW_ORS,
      siteName: 'Porto Polymers Lda'
    })
    await UpdateOverseasSitePage.newInterimSite(INTERIM_SITE)
    await waitForPath('/check-your-answers')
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
      expect.stringContaining('In-year change application submitted')
    )
    await expect(
      UpdateOverseasSitePage.submittedReferences
    ).toBeElementsArrayOfSize(1)
    await expect(UpdateOverseasSitePage.submittedReference).toHaveText(
      IN_YEAR_CHANGE_REFERENCE
    )
    progress.submitted = true
  })

  it('AC06: shows it Pending with its new ORS ID, as a "New registered ORS" case', async function () {
    requireStage(this, progress, 'submitted')
    await browser.url(OVERSEAS_SITES_PATH)
    const rowId = ManageOverseasSitesPage.newSiteRowId(progress.submittedItemId)

    await expect(ManageOverseasSitesPage.siteName(rowId)).toHaveText(
      'Porto Polymers Lda'
    )
    await expect(ManageOverseasSitesPage.siteStatusTag(rowId)).toHaveText(
      'Pending'
    )
    await expect(ManageOverseasSitesPage.siteOrsId(rowId)).toHaveText(ORS_ID)
    const orsId = await ManageOverseasSitesPage.siteOrsId(rowId).getText()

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
    // User, 2026-12-03: with every detail re-accreditation's add-ORS takes.
    expect(workItem.code1).toBe(NEW_ORS.baselCode)
    expect(workItem.repatriatedLoads).toBe(NEW_ORS.repatriatedLoads)
    expect(workItem.interimSiteNames).toEqual([INTERIM_SITE.siteName])
  })
})
