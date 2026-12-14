import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddOrsSiteContactPage from 'page-objects/add-ors-site-contact.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import AddToAccreditationPage from 'page-objects/add-to-accreditation.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import NewOrsCheckAnswersPage from 'page-objects/new-ors-check-answers.page'
import NewOrsAddToAccreditationPage from 'page-objects/new-ors-add-to-accreditation.page'

import {
  DOCKER_ONLY_TAG,
  skipDockerOnlyOnDeployedEnvironment
} from '../helpers/docker-only.js'
import { reportDetails, reportStep } from '../helpers/report-step.js'
import { requireStage } from '../helpers/require-stage.js'
import { clearSandboxChangeRequests } from '../helpers/sandbox-mongo.js'
import { readSeededYear } from '../helpers/seeded-year.js'
import { waitForPath } from '../helpers/wait-for-url.js'
import {
  MANAGE_PATH,
  MATERIAL,
  ORGANISATION_ID,
  ORGANISATION_NAME,
  ORS,
  OVERSEAS_SITES_PATH
} from '../fixtures/in-year-update-org.js'

// RA-659: an operator adds a brand-new ORS to their registration, up to the
// change application. Org 50025 (test/fixtures/in-year-update-org.js), which
// no other spec in the parallel run drives (RA-667's and RA-683's, which do,
// run serially after it), is accredited, so the new ORS sits in the same
// draft as adding registered ORS C to the accreditation.
//
//   1 AC03  the steps from the manage ORS page's "Add a new overseas
//           reprocessing site": name, location, contact and recycling
//           operations, each refusing what is missing or wrong
//   2       check your answers, changing the contact email from it
//   3       the change application lists it as "New registered ORS", charge
//           "-", and nothing to pay
//   4       save and come back: the manage ORS page lists it "-", and its
//           View change application opens the change application, whose row
//           opens its answers
//   5       add registered C: C is charged, the new ORS still "-"
//   6       remove the new ORS: C stays
//   7 AC03  a new ORS left after its name step cannot be submitted
//   8       RA-875: remove C from the change application: it comes back
//           there, leaving the incomplete new ORS
//
// Submitting it, and the case management work item that raises, need the
// real case management services: test/specs/monorepo/add-new-registered-ors.monorepo.js.
//
// Nothing here is submitted, but the draft stays, so the run first deletes
// 50025's change requests from the sandbox's MongoDB.

const NEW_ORS = {
  siteName: 'Lisbon Plastics Lda',
  addressLine1: '1 Rua Nova',
  townOrCity: 'Lisbon',
  country: 'Portugal',
  coordinates: '38.7223, -9.1393',
  contactName: 'Ana Silva',
  contactEmail: 'ana.silva@example.com'
}

const NEW_SITE_ITEM_PATH = /\/new-overseas-site\/([0-9a-f-]{36})\//

describe(`RA-659: add a new registered ORS to the change application ${DOCKER_ONLY_TAG}`, () => {
  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  const progress = {}
  let itemId
  let incompleteItemId

  before(async () => {
    reportDetails(
      `Cleared organisation ${ORGANISATION_ID}`,
      await clearSandboxChangeRequests(ORGANISATION_ID)
    )
    await browser.deleteCookies()
    await LoginPage.open()
    await LoginPage.openOperatorLogin()
    await LoginPage.loginAsOperator()
    await readSeededYear({
      managePath: MANAGE_PATH,
      organisationName: ORGANISATION_NAME,
      material: MATERIAL
    })
  })

  after(async () => {
    await LoginPage.signOut()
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
      // RA-667: 50025 is accredited, so it is asked whether to add the site
      // to the accreditation; No keeps it a new registered ORS. po9.19:
      // nothing is pre-selected, and the answer is kept for a return.
      await waitForPath('/add-to-accreditation')
      await expect(NewOrsAddToAccreditationPage.yesRadio).not.toBeSelected()
      await expect(NewOrsAddToAccreditationPage.noRadio).not.toBeSelected()
      await NewOrsAddToAccreditationPage.answer(false)
      await waitForPath('/check-your-answers')
      await NewOrsAddToAccreditationPage.open(MANAGE_PATH, itemId)
      await expect(NewOrsAddToAccreditationPage.noRadio).toBeSelected()
      await NewOrsAddToAccreditationPage.continue()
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

  it('save and come back: the manage ORS page lists it, with View change application', async function () {
    requireStage(this, progress, 'listed')
    await browser.url(OVERSEAS_SITES_PATH)
    const rowId = ManageOverseasSitesPage.newSiteRowId(itemId)

    await expect(ManageOverseasSitesPage.siteName(rowId)).toHaveText(
      NEW_ORS.siteName
    )
    // RA-876: no ORS status until granted, so Status is "-".
    await expect(ManageOverseasSitesPage.orsStatusEmpty(rowId)).toHaveText('-')
    await expect(ManageOverseasSitesPage.viewRequestLink(rowId)).toHaveText(
      expect.stringContaining('View change application')
    )
    await ManageOverseasSitesPage.clickAndWaitForNextPage(
      ManageOverseasSitesPage.viewRequestLink(rowId)
    )
    // RA-659: it goes to the change application, as the banner does; its
    // row opens the new ORS's answers.
    await waitForPath('/change-application')
    await AccreditationRequestsPage.clickAndWaitForNextPage(
      AccreditationRequestsPage.requestViewLink(itemId)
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
    // RA-717: only C is charged.
    await expect(AccreditationRequestsPage.chargeTotal).toHaveText('£328.00')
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

  it('AC03: cannot submit with a new ORS that is missing information', async function () {
    requireStage(this, progress, 'removed')
    // Each step saves as soon as it is valid, so a new ORS left after its name
    // step is a draft item, which the change application must refuse.
    await browser.url(OVERSEAS_SITES_PATH)
    await ManageOverseasSitesPage.clickAndWaitForNextPage(
      ManageOverseasSitesPage.addNewSiteButton
    )
    await waitForPath('/new-overseas-site')
    await AddOrsSiteNamePage.enterSiteName('Braga Plastics Lda')
    await AddOrsSiteNamePage.continue()
    await waitForPath('/location')
    incompleteItemId = NEW_SITE_ITEM_PATH.exec(await browser.getUrl())[1]
    await AddOrsSiteLocationPage.clickAndWaitForNextPage(
      AddOrsSiteLocationPage.cancelLink
    )
    await waitForPath('/overseas-sites')

    await browser.url(`${MANAGE_PATH}/change-application`)
    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      2
    )
    await AccreditationRequestsPage.continue()

    expect(new URL(await browser.getUrl()).pathname).toBe(
      `${MANAGE_PATH}/change-application`
    )
    await expect(
      AccreditationRequestsPage.errorRequest(incompleteItemId)
    ).toHaveText('Braga Plastics Lda is missing information')
    // C is complete, so only the new ORS is named.
    await expect(
      AccreditationRequestsPage.errorRequest(ORS.c.orsId)
    ).not.toExist()
    progress.incomplete = true
  })

  // RA-875: adding a registered ORS to the accreditation has the same red
  // Remove as the other items, and comes back to the change application, not
  // to Manage overseas reprocessing sites.
  it('removes C, returning to the change application', async function () {
    requireStage(this, progress, 'incomplete')
    await browser.url(`${MANAGE_PATH}/change-application`)
    await expect(
      AccreditationRequestsPage.requestRemoveButton(ORS.c.orsId)
    ).toHaveText(expect.stringContaining('Remove'))

    await AccreditationRequestsPage.removeRequest(ORS.c.orsId)

    expect(new URL(await browser.getUrl()).pathname).toBe(
      `${MANAGE_PATH}/change-application`
    )
    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      1
    )
    await expect(
      AccreditationRequestsPage.requestRow(incompleteItemId)
    ).toExist()
    await expect(
      AccreditationRequestsPage.requestRow(ORS.c.orsId)
    ).not.toExist()
  })
})
