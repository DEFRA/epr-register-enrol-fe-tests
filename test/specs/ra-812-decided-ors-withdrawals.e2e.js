import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import ChangeRequestsPage from 'page-objects/change-requests.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import {
  DOCKER_ONLY_TAG,
  skipDockerOnlyOnDeployedEnvironment
} from '../helpers/docker-only.js'
import { readSeededYear } from '../helpers/seeded-year.js'
import {
  ORGANISATION_NAME,
  MATERIAL,
  MANAGE_PATH,
  ORS,
  INTERIM,
  CHANGE_ITEMS
} from '../fixtures/withdrawn-ors-org.js'
import { SUBMITTER_NAME } from '../fixtures/change-request-seed.js'

/**
 * RA-812: what the operator sees of ORS withdrawals the regulator has
 * decided - the change request pages show a granted withdrawal valid to its
 * date with no valid from date (AC07) and a refused one with neither date
 * (AC10), and the overseas-sites page shows the withdrawn ORS as registered
 * only, still listing its interim site (RA-667: a withdrawal leaves the
 * ORS's interim sites alone), so it can be added back.
 *
 * Runs against the backend's dev seed only (DevExporterAccreditationSeedService
 * and DevChangeRequestSeedService, with FeatureFlags__InYearChangesEnabled):
 * org 50050 (test/fixtures/withdrawn-ors-org.js), which exists only for this
 * spec, so no other spec's seeded data changes. Making and confirming the
 * decision is covered end to end by
 * monorepo/withdraw-accredited-ors.monorepo.js. Nothing here writes.
 * Docker-only because deployed environments have no such seed.
 */

const LIST_PATH = `${MANAGE_PATH}/change-requests`
const OVERSEAS_SITES_PATH = `${MANAGE_PATH}/overseas-sites`
const { corkWithdrawalGranted, bilbaoWithdrawalRefused } = CHANGE_ITEMS

async function expectSubmittedDetails(item, year) {
  const detail = ChangeRequestDetailPage
  await expect(detail.requestType).toHaveText(item.type)
  await expect(detail.requestSent).toHaveText(item.sent(year))
  await expect(detail.requestSubmittedBy).toHaveText(SUBMITTER_NAME)
  await expect(detail.requestReference).toHaveText(item.reference(year))
  await expect(detail.actions).toBeElementsArrayOfSize(0)
}

describe(`RA-812: decided ORS withdrawals ${DOCKER_ONLY_TAG}`, () => {
  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  // Set by the first beforeEach, from the manage page caption.
  let year

  beforeEach(async () => {
    await browser.deleteCookies()
    await LoginPage.open()
    await LoginPage.openOperatorLogin()
    await LoginPage.loginAsOperator()
    if (!year) {
      year = await readSeededYear({
        managePath: MANAGE_PATH,
        organisationName: ORGANISATION_NAME,
        material: MATERIAL
      })
    }
  })

  afterEach(async () => {
    await LoginPage.signOut()
  })

  it('lists both withdrawals, the granted one first', async () => {
    await ChangeRequestsPage.open(LIST_PATH)

    const items = [corkWithdrawalGranted, bilbaoWithdrawalRefused]
    expect(await ChangeRequestsPage.rowItemIds()).toEqual(
      items.map((item) => item.itemId(year))
    )
    for (const item of items) {
      await expect(ChangeRequestsPage.status(item.itemId(year))).toHaveText(
        item.status
      )
      await expect(ChangeRequestsPage.type(item.itemId(year))).toHaveText(
        item.type
      )
    }
  })

  it('AC07: shows a granted withdrawal valid to its date, with no valid from date', async () => {
    const item = corkWithdrawalGranted
    await ChangeRequestDetailPage.open(`${LIST_PATH}/${item.itemId(year)}`)

    await expect(ChangeRequestDetailPage.statusTag).toHaveText('Granted')
    await expectSubmittedDetails(item, year)
    await expect(ChangeRequestDetailPage.requestValidFrom).toHaveText(
      'Not applicable'
    )
    await expect(ChangeRequestDetailPage.requestValidTo).toHaveText(
      item.validTo(year)
    )
  })

  it('AC10: shows a refused withdrawal with neither date', async () => {
    const item = bilbaoWithdrawalRefused
    await ChangeRequestDetailPage.open(`${LIST_PATH}/${item.itemId(year)}`)

    await expect(ChangeRequestDetailPage.statusTag).toHaveText('Refused')
    await expectSubmittedDetails(item, year)
    await expect(ChangeRequestDetailPage.requestValidFrom).toHaveText(
      'Not applicable'
    )
    await expect(ChangeRequestDetailPage.requestValidTo).toHaveText(
      'Not applicable'
    )
  })

  it('shows the withdrawn ORS as registered only, with its interim site, and the refused one still approved', async () => {
    await ManageOverseasSitesPage.open(OVERSEAS_SITES_PATH)
    const page = ManageOverseasSitesPage

    await expect(page.orsStatusTag(ORS.cork)).toHaveText('Registered')
    await expect(page.orsStatusTag(ORS.cork)).toHaveElementClass(
      'govuk-tag--grey'
    )
    // RA-667: a withdrawal leaves the ORS's interim sites alone.
    await expect(page.interimSiteDisclosureSummary(ORS.cork)).toHaveText(
      'Interim sites (1)'
    )
    await expect(page.interimSiteRowIn(ORS.cork, INTERIM.dublin)).toBeExisting()
    // No request holds it, so it can be added back.
    await expect(page.addToAccreditationButton(ORS.cork)).toBeExisting()
    await expect(page.withdrawSiteLink(ORS.cork)).not.toBeExisting()

    await expect(page.orsStatusTag(ORS.bilbao)).toHaveText('Approved')
    await expect(page.orsStatusTag(ORS.bilbao)).toHaveElementClass(
      'govuk-tag--green'
    )
    await expect(page.addToAccreditationButton(ORS.bilbao)).not.toBeExisting()
  })
})
