import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsBaselCodesPage from 'page-objects/add-ors-basel-codes.page'
import AddOrsConditionsOfExportPage from 'page-objects/add-ors-conditions-of-export.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import UpdateOverseasSitePage from 'page-objects/update-overseas-site.page'

import {
  DOCKER_ONLY_TAG,
  skipDockerOnlyOnDeployedEnvironment
} from '../helpers/docker-only.js'
import {
  addSiteToChangeRequest,
  patchChangeRequestSite,
  removeChangeRequestSite
} from '../helpers/case-management.js'
import { reportDetails } from '../helpers/report-step.js'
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
  REJECTED_LOADS,
  accreditationApplicationId,
  updatePath
} from '../fixtures/steel-missing-answers-org.js'

// RA-935: an approved ORS imported from Re/Ex can lack its Basel codes,
// recycling operations and (steel and aluminium) conditions of export. Updating
// it, each one it lacks shows "Missing information" with a Change link, and
// the update can't go on to the declaration until all are added. Answers it
// holds stay read-only. Org 50052, a Steel exporter
// (test/fixtures/steel-missing-answers-org.js):
//
//   1 AC4, AC8  ORS 001 (holds all but the conditions of export) shows its Basel
//               code and rejected loads arrangements, read-only; only the
//               conditions of export are missing, with a Change link
//   2 AC4       the backend refuses a change to ORS 001's Basel code (the UI
//               offers no way to send one, so the API is called directly)
//   3 AC1-3     ORS 002 (holds none of the three): each is missing, with a
//               Change link
//   4 AC1, AC5  adding its Basel codes: the tag goes, the row shows them and
//               keeps its Change link; the other two are still missing
//   5 AC6       Save and continue stays on the ORS while it is still missing
//               information, its error linking to the first missing row; the
//               change application refuses to go on to the declaration too
//   6 AC2, AC3  adding its recycling operations and conditions of export
//   7 AC6       Save and continue goes to the change application, which now
//               goes on to the declaration
//
// The update is not submitted: the sandbox runs no case management, so it
// would never be granted. Owns org 50052, so it runs alongside the other
// specs; it deletes the org's change requests from the sandbox's MongoDB
// before and after, so it can be re-run.

const ADDED = {
  baselCodes: ['B1010'],
  conditionsOfExport: 'Yes'
}

describe(`RA-935: add the answers an approved ORS lacks to its update ${DOCKER_ONLY_TAG}`, () => {
  const progress = {}
  let applicationId

  const clear = async () =>
    reportDetails(
      `Cleared organisation ${ORGANISATION_ID}`,
      await clearSandboxChangeRequests(ORGANISATION_ID)
    )

  before(async function () {
    skipDockerOnlyOnDeployedEnvironment(this)
    await clear()
  })

  after(async () => {
    // Mocha runs after() even when before() skipped the suite, and the clear
    // needs the sandbox's MongoDB, which deployed environments do not have.
    if (process.env.ENVIRONMENT) {
      return
    }
    await clear()
  })

  beforeEach(async () => {
    await browser.deleteCookies()
    await LoginPage.open()
    await LoginPage.openOperatorLogin()
    await LoginPage.loginAsOperator()
    const year = await readSeededYear({
      managePath: MANAGE_PATH,
      organisationName: ORGANISATION_NAME,
      material: MATERIAL
    })
    applicationId = accreditationApplicationId(year)
  })

  afterEach(async () => {
    await LoginPage.signOut()
  })

  // From the manage page (which puts the accreditation in the session the
  // update pages read), its overseas sites page and the ORS's Change link.
  async function openUpdate(site) {
    await ManageRegistrationAccreditationPage.openManageOverseasSites()
    await ManageOverseasSitesPage.changeSite(site.siteId)
    await waitForPath(updatePath(applicationId, site.siteId))
    await UpdateOverseasSitePage.pageHeading.waitForDisplayed()
  }

  // Follows a row's Change link on the site's update to its step, which is
  // the RA-492 question.
  async function openStep(site, rowId, step) {
    await UpdateOverseasSitePage.openRowAction(rowId)
    await waitForPath(
      `${updatePath(applicationId, site.siteId)}/details/${step}`
    )
  }

  async function backToDetails(site, banner) {
    await waitForPath(updatePath(applicationId, site.siteId))
    await expect(UpdateOverseasSitePage.successBanner).toHaveText(
      expect.stringContaining(banner)
    )
  }

  const page = UpdateOverseasSitePage

  it('AC4, AC8: shows the answers an ORS holds, read-only, and tags only the one it lacks', async () => {
    await openUpdate(ORS.duisburg)

    // Held: shown (RA-935 fixed the Basel codes and rejected loads showing
    // blank), with neither a Change link nor a tag.
    await expect(page.rowValue('basel-codes')).toHaveText(
      ORS.duisburg.baselCodes
    )
    await expect(page.rowValue('recycling-operation')).toHaveText(
      ORS.duisburg.operationCodes
    )
    await expect(page.rowValue('repatriated-loads')).toHaveText(REJECTED_LOADS)
    for (const held of ['basel-codes', 'recycling-operation']) {
      await expect(page.rowAction(held)).not.toBeExisting()
      await expect(page.rowMissingTag(held)).not.toBeExisting()
    }

    // Lacking: the conditions of export, which steel is asked for.
    await expect(page.rowMissingTag('conditions-of-export')).toHaveText(
      'Missing information'
    )
    await expect(page.rowAction('conditions-of-export')).toBeDisplayed()
  })

  it('AC4: refuses a change to the Basel code an ORS holds, server-side', async () => {
    // An update of ORS 001 is started through the API for this, and taken back
    // out after (the last site out deletes the draft), so the steps below
    // start from no change application.
    const { siteId } = ORS.duisburg
    expect(
      await addSiteToChangeRequest(
        ORGANISATION_ID,
        applicationId,
        siteId,
        'update-overseas-site'
      )
    ).toBe(201)
    let removed
    try {
      // Not the B3011 it holds.
      const refused = await patchChangeRequestSite(
        ORGANISATION_ID,
        applicationId,
        siteId,
        { baselCodes: ['B1010'] }
      )
      expect(refused.statusCode).toBe(400)
      expect(Object.keys(refused.body.errors)).toEqual(['baselCodes'])
    } finally {
      removed = await removeChangeRequestSite(
        ORGANISATION_ID,
        applicationId,
        siteId
      )
    }
    expect(removed).toBe(204)
  })

  it('AC1-3: tags each answer an ORS lacks Missing information, with a Change link', async () => {
    await openUpdate(ORS.bilbao)

    for (const missing of [
      'recycling-operation',
      'basel-codes',
      'conditions-of-export'
    ]) {
      await expect(page.rowMissingTag(missing)).toHaveText(
        'Missing information'
      )
      await expect(page.rowAction(missing)).toBeDisplayed()
    }
    await expect(page.rowValue('repatriated-loads')).toHaveText(REJECTED_LOADS)
    await expect(page.rowAction('basel-codes')).toHaveAttribute(
      'href',
      `${updatePath(applicationId, ORS.bilbao.siteId)}/details/basel-codes`
    )
  })

  it('AC1, AC5: adds the Basel codes, which then show in place of the tag, still changeable', async () => {
    await openUpdate(ORS.bilbao)
    await openStep(ORS.bilbao, 'basel-codes', 'basel-codes')
    await AddOrsBaselCodesPage.enterCodes(ADDED.baselCodes)
    await AddOrsBaselCodesPage.continue()
    await backToDetails(ORS.bilbao, 'Basel convention codes updated')

    await expect(page.rowMissingTag('basel-codes')).not.toBeExisting()
    await expect(page.rowValue('basel-codes')).toHaveText(
      ADDED.baselCodes.join(', ')
    )
    await expect(page.rowAction('basel-codes')).toBeDisplayed()
    // The other two are still to add.
    await expect(page.rowMissingTag('recycling-operation')).toBeDisplayed()
    await expect(page.rowMissingTag('conditions-of-export')).toBeDisplayed()
    progress.baselAdded = true
  })

  it('AC6: neither Save and continue nor the change application will go on while the ORS is still missing information', async function () {
    requireStage(this, progress, 'baselAdded')
    await openUpdate(ORS.bilbao)
    await page.saveAndContinue()
    await waitForPath(
      `${updatePath(applicationId, ORS.bilbao.siteId)}/continue`
    )
    await expect(page.errorSummary).toBeDisplayed()
    await expect(page.errorMessage).toHaveText(
      'Add the missing information before you continue.'
    )
    // Basel codes are added, so the first missing row is the recycling
    // operations.
    await expect(page.errorMessage).toHaveAttribute(
      'href',
      '#row-recycling-operation'
    )
    await expect(page.rowMissingTag('recycling-operation')).toBeDisplayed()

    // Another ORS could still be missing information, so the change
    // application keeps its own check.
    await AccreditationRequestsPage.open(MANAGE_PATH)
    await AccreditationRequestsPage.pageHeading.waitForDisplayed()
    await AccreditationRequestsPage.continue()
    expect(new URL(await browser.getUrl()).pathname).toBe(
      `${MANAGE_PATH}/change-application`
    )
    await expect(
      AccreditationRequestsPage.errorRequest(ORS.bilbao.orsId)
    ).toHaveText(
      `${ORS.bilbao.siteName} (${ORS.bilbao.orsId}) is missing information`
    )
    // The error links back to the ORS.
    await expect(
      AccreditationRequestsPage.errorRequest(ORS.bilbao.orsId)
    ).toHaveAttribute(
      'href',
      expect.stringContaining(updatePath(applicationId, ORS.bilbao.siteId))
    )
  })

  it('AC2, AC3: adds the recycling operations and conditions of export', async function () {
    requireStage(this, progress, 'baselAdded')
    await openUpdate(ORS.bilbao)

    await openStep(ORS.bilbao, 'recycling-operation', 'recycling-operation')
    const code = await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
    await AddOrsRecyclingOperationPage.continue()
    await backToDetails(ORS.bilbao, 'Recycling operations updated')
    await expect(page.rowMissingTag('recycling-operation')).not.toBeExisting()
    await expect(page.rowValue('recycling-operation')).toHaveText(code)

    await openStep(ORS.bilbao, 'conditions-of-export', 'conditions-of-export')
    await AddOrsConditionsOfExportPage.selectYes()
    await AddOrsConditionsOfExportPage.continue()
    await backToDetails(ORS.bilbao, 'Conditions of export updated')
    await expect(page.rowMissingTag('conditions-of-export')).not.toBeExisting()
    await expect(page.rowValue('conditions-of-export')).toHaveText(
      ADDED.conditionsOfExport
    )
    // Nothing is missing now.
    await expect(page.rowValue('basel-codes')).toHaveText(
      ADDED.baselCodes.join(', ')
    )
    progress.allAdded = true
  })

  it('AC6: with nothing missing, Save and continue goes to the change application, which goes on to the declaration', async function () {
    requireStage(this, progress, 'allAdded')
    await openUpdate(ORS.bilbao)
    await page.saveAndContinue()
    await waitForPath(`${MANAGE_PATH}/change-application`)
    await AccreditationRequestsPage.pageHeading.waitForDisplayed()
    await expect(
      AccreditationRequestsPage.errorRequest(ORS.bilbao.orsId)
    ).not.toBeExisting()
    await AccreditationRequestsPage.continue()
    await waitForPath('/declaration')
  })
})
