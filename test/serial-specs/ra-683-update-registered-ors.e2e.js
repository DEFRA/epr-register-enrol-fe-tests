import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import NewOrsCheckAnswersPage from 'page-objects/new-ors-check-answers.page'
import UpdateRegisteredOrsDetailsPage from 'page-objects/update-registered-ors-details.page'

import {
  DOCKER_ONLY_TAG,
  skipDockerOnlyOnDeployedEnvironment
} from '../helpers/docker-only.js'
import { reportDetails } from '../helpers/report-step.js'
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

// RA-683: an operator changes the details of a registered ORS, up to the
// change application. Org 50025's registered ORS C (Ghent Recycling NV):
//
//   1 AC01  Change on its row opens its details page: header and six rows
//   2       changing the name from the page goes to check your answers
//   3 AC03  the change application lists it as "Update registered ORS", with
//           charge "-" and nothing to pay
//   4       the manage ORS page shows it Draft, View on its check
//           your answers, and no Change link (AC02)
//   5       Remove takes it out and the Change link comes back
//
// Serial: org 50025 is also RA-659's, and each run clears its change requests.
//
// Submitting it and approval by case management need the real services:
// test/specs/monorepo/update-registered-ors.monorepo.js. The run first
// deletes 50025's change requests from the sandbox's MongoDB.

const RENAMED = 'Ghent Recycling Renamed NV'

describe(`RA-683: update a registered ORS's details ${DOCKER_ONLY_TAG}`, () => {
  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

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

  it('AC01: Change opens the registered ORS details page', async () => {
    await browser.url(OVERSEAS_SITES_PATH)
    await ManageOverseasSitesPage.clickAndWaitForNextPage(
      ManageOverseasSitesPage.changeSiteLink(ORS.c.siteId)
    )
    await waitForPath(`/update-registered-ors/${ORS.c.orsId}`)

    await expect(
      UpdateRegisteredOrsDetailsPage.headerValue('site-id')
    ).toHaveText(ORS.c.orsId)
    await expect(
      UpdateRegisteredOrsDetailsPage.rowValue('site-name')
    ).toHaveText(ORS.c.siteName)
    for (const id of [
      'site-name',
      'location',
      'contact-name',
      'contact-email',
      'contact-phone',
      'recycling-operations'
    ]) {
      await expect(UpdateRegisteredOrsDetailsPage.changeLink(id)).toExist()
    }
  })

  it('changes the name and lands on check your answers', async () => {
    await UpdateRegisteredOrsDetailsPage.change('site-name')
    await waitForPath('/site-name')
    await AddOrsSiteNamePage.enterSiteName(RENAMED)
    await AddOrsSiteNamePage.continue()
    await waitForPath('/check-your-answers')

    await expect(NewOrsCheckAnswersPage.rowValue('site-name')).toHaveText(
      RENAMED
    )
    await NewOrsCheckAnswersPage.continue()
    await waitForPath('/change-application')
  })

  it('AC03: the change application shows it as an uncharged "Update registered ORS"', async () => {
    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      1
    )
    await expect(AccreditationRequestsPage.requestRows[0]).toHaveText(
      expect.stringContaining('Update registered ORS')
    )
    await expect(AccreditationRequestsPage.chargeInset).not.toExist()
  })

  // RA-876: its own status only, and "View change application" to the draft
  // submission page, as for every kind of change.
  it('AC02: the manage ORS page shows it Registered, with View change application and no Change', async () => {
    await browser.url(OVERSEAS_SITES_PATH)

    await expect(
      ManageOverseasSitesPage.siteStatusCell(ORS.c.siteId)
    ).toHaveText('Registered')
    await expect(
      ManageOverseasSitesPage.viewRequestLink(ORS.c.siteId)
    ).toExist()
    await expect(
      ManageOverseasSitesPage.changeSiteLink(ORS.c.siteId)
    ).not.toExist()

    await ManageOverseasSitesPage.clickAndWaitForNextPage(
      ManageOverseasSitesPage.viewRequestLink(ORS.c.siteId)
    )
    await waitForPath('/change-application')
  })
})
