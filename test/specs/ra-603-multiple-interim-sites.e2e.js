import { $, browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import OverseasReprocessingSitesPage from 'page-objects/overseas-reprocessing-sites.page'
import { getOverseasSites } from '../helpers/case-management.js'
import {
  createOrsWithInterimSite,
  addInterimSite
} from '../helpers/interim-site-journey.js'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import { markInterimSiteCarriedOver } from '../helpers/sandbox-mongo.js'

/**
 * RA-603: an overseas reprocessing site can carry more than one interim site.
 * RA-897: Withdraw from application keeps every removed interim site, whether
 * it was added in this application or carried over, in a "Withdrawn interim
 * sites" list, from where it can be added back.
 *
 * Picks up where interim-site.e2e.js leaves off. That spec proves an ORS can
 * have AN interim site; this proves it can have several, that they stay
 * independent of each other, and how withdrawing treats each kind (RA-897).
 *
 * Each test builds its own ORS, but they all share ONE accreditation: the
 * journey resumes the fixed interim-site test org rather than creating a new
 * application. These journeys mutate the thing they assert on - withdrawing,
 * restoring, adding - so every read here is scoped to the ORS the test created,
 * whose id createOrsWithInterimSite returns. Nothing may select "the first ORS
 * on the page" or count interim rows page-wide: those pick up the other tests'
 * ORSs, and previous runs' too, since mongo is not reset between runs.
 */

describe('RA-603: several interim sites on one overseas reprocessing site @docker-only', () => {
  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  beforeEach(async () => {
    await browser.deleteCookies()
    await LoginPage.open()
    await browser.execute(() => {
      // eslint-disable-next-line no-undef
      localStorage.clear()
      // eslint-disable-next-line no-undef
      sessionStorage.clear()
    })
    await LoginPage.openOperatorLogin()
    await LoginPage.loginAsOperator()
    await OperatorPage.open()
  })

  afterEach(async () => {
    await LoginPage.signOut()
  })

  // AC01/AC06: the restriction this ticket exists to lift. The backend used to
  // 409 the second interim site, and the page offered no way to ask for one.
  it('adds a second interim site to an ORS that already has one, keeping the first', async () => {
    const { orsSiteId } = await createOrsWithInterimSite({
      orsName: 'RA-603 Multi Interim GmbH',
      interimSiteName: 'RA-603 First Interim Depot'
    })

    const interimSiteIds =
      await OverseasReprocessingSitesPage.interimSiteIdsIn(orsSiteId)
    expect(interimSiteIds).toHaveLength(1)
    const firstId = interimSiteIds[0]

    await OverseasReprocessingSitesPage.addAnotherInterimSite(orsSiteId)
    await addInterimSite({
      siteName: 'RA-603 Second Interim Depot',
      operationCodes: ['R13']
    })

    expect(
      await OverseasReprocessingSitesPage.interimSiteIdsIn(orsSiteId)
    ).toHaveLength(2)

    // The one that was already there is untouched, and keeps its own id.
    await expect(
      OverseasReprocessingSitesPage.interimSiteNameValue(firstId)
    ).toHaveText(expect.stringContaining('RA-603 First Interim Depot'))
  })

  // AC05: withdrawing one must leave the others alone.
  it('withdraws one interim site and leaves the other untouched', async () => {
    const { orsSiteId } = await createOrsWithInterimSite({
      orsName: 'RA-603 Withdraw One GmbH',
      interimSiteName: 'RA-603 Keep Me'
    })
    await OverseasReprocessingSitesPage.addAnotherInterimSite(orsSiteId)
    await addInterimSite({
      siteName: 'RA-603 Withdraw Me',
      operationCodes: ['R13']
    })

    const interimSiteIds =
      await OverseasReprocessingSitesPage.interimSiteIdsIn(orsSiteId)
    expect(interimSiteIds).toHaveLength(2)
    const [keepId, withdrawId] = interimSiteIds

    await OverseasReprocessingSitesPage.removeInterimSite(withdrawId)
    await expect(browser).toHaveUrl(
      expect.stringContaining('/select-overseas-sites')
    )

    // Gone from the DOM, not merely hidden. The disclosure re-renders collapsed
    // after the POST, so not.toBeDisplayed() would pass whether or not the
    // withdrawal actually worked.
    await expect(
      OverseasReprocessingSitesPage.interimSiteRow(withdrawId)
    ).not.toBeExisting()

    await OverseasReprocessingSitesPage.openInterimSiteDisclosure(orsSiteId)
    await expect(
      OverseasReprocessingSitesPage.interimSiteRow(keepId)
    ).toBeExisting()
  })

  // RA-897: the row action reads "Withdraw from application", and no banner
  // announces the withdrawal.
  it('labels the interim row action Withdraw from application and shows no withdrawn banner', async () => {
    const { orsSiteId } = await createOrsWithInterimSite({
      orsName: 'RA-667 Remove Label GmbH',
      interimSiteName: 'RA-667 Remove Label Depot'
    })
    const [targetId] =
      await OverseasReprocessingSitesPage.interimSiteIdsIn(orsSiteId)

    await expect(
      OverseasReprocessingSitesPage.removeInterimSiteButton(targetId)
    ).toHaveText('Withdraw from application')

    await OverseasReprocessingSitesPage.removeInterimSite(targetId)

    await expect(
      $('[data-testid="interim-site-withdrawn-banner"]')
    ).not.toBeExisting()
  })

  // RA-897 AC1, AC2: an interim site added in this application and then
  // withdrawn is kept, listed under "Withdrawn interim sites", and can be added
  // back as the same site.
  it('keeps a never-approved interim site on withdraw and adds it back', async () => {
    const { organisationId, applicationId, orsSiteId } =
      await createOrsWithInterimSite({
        orsName: 'RA-897 Withdraw And Add Back GmbH',
        interimSiteName: 'RA-897 Withdraw And Add Back Depot'
      })
    const [targetId] =
      await OverseasReprocessingSitesPage.interimSiteIdsIn(orsSiteId)
    const findRecord = async () =>
      (await getOverseasSites(organisationId, applicationId))
        .flatMap((site) => site.interimSites ?? [])
        .find((interim) => String(interim.siteId) === String(targetId))
    const before = await findRecord()
    expect(before.removedAt).toBeFalsy()
    expect(before.siteNumber).toBeTruthy()

    await OverseasReprocessingSitesPage.removeInterimSite(targetId)
    await expect(browser).toHaveUrl(
      expect.stringContaining('/select-overseas-sites')
    )

    await expect(
      OverseasReprocessingSitesPage.interimSiteRow(targetId)
    ).not.toBeExisting()
    await expect(
      OverseasReprocessingSitesPage.withdrawnInterimSiteDisclosureSummary(
        orsSiteId
      )
    ).toHaveText(expect.stringContaining('Withdrawn interim sites (1)'))
    await OverseasReprocessingSitesPage.openWithdrawnInterimSiteDisclosure(
      orsSiteId
    )
    await expect(
      OverseasReprocessingSitesPage.withdrawnInterimSiteRow(targetId)
    ).toBeExisting()
    await expect(
      OverseasReprocessingSitesPage.restoreInterimSiteButton(targetId)
    ).toHaveText('Add to application')
    expect((await findRecord()).removedAt).toBeTruthy()

    await OverseasReprocessingSitesPage.restoreInterimSite(orsSiteId, targetId)
    await expect(browser).toHaveUrl(
      expect.stringContaining('/select-overseas-sites')
    )

    await OverseasReprocessingSitesPage.openInterimSiteDisclosure(orsSiteId)
    await expect(
      OverseasReprocessingSitesPage.interimSiteRow(targetId)
    ).toBeExisting()
    await expect(
      OverseasReprocessingSitesPage.removeInterimSiteButton(targetId)
    ).toBeExisting()
    await expect(
      OverseasReprocessingSitesPage.withdrawnInterimSiteRow(targetId)
    ).not.toBeExisting()
    const after = await findRecord()
    expect(after.removedAt).toBeFalsy()
    expect(after.siteId).toBe(before.siteId)
    expect(after.siteNumber).toBe(before.siteNumber)
  })

  // RA-897: a previously approved interim site (carried over in a
  // re-accreditation) is listed under "Withdrawn interim sites" as well.
  // Add to application clears removedAt and brings back Change | Withdraw.
  it('withdraws a previously approved interim site and adds it back', async () => {
    const { organisationId, applicationId, orsSiteId } =
      await createOrsWithInterimSite({
        orsName: 'RA-667 Carried Over GmbH',
        interimSiteName: 'RA-667 Carried Over Depot'
      })
    const [targetId] =
      await OverseasReprocessingSitesPage.interimSiteIdsIn(orsSiteId)
    const { modified } = await markInterimSiteCarriedOver(
      applicationId,
      targetId
    )
    expect(modified).toBe(1)
    await browser.refresh()

    await OverseasReprocessingSitesPage.openInterimSiteDisclosure(orsSiteId)
    await OverseasReprocessingSitesPage.removeInterimSite(targetId)
    await expect(browser).toHaveUrl(
      expect.stringContaining('/select-overseas-sites')
    )

    await expect(
      OverseasReprocessingSitesPage.interimSiteRow(targetId)
    ).not.toBeExisting()
    await OverseasReprocessingSitesPage.openWithdrawnInterimSiteDisclosure(
      orsSiteId
    )
    await expect(
      OverseasReprocessingSitesPage.withdrawnInterimSiteRow(targetId)
    ).toBeExisting()
    await expect(
      OverseasReprocessingSitesPage.restoreInterimSiteButton(targetId)
    ).toHaveText('Add to application')
    await expect(
      OverseasReprocessingSitesPage.removeInterimSiteButton(targetId)
    ).not.toBeExisting()

    const removed = (await getOverseasSites(organisationId, applicationId))
      .flatMap((site) => site.interimSites ?? [])
      .find((interim) => String(interim.siteId) === String(targetId))
    expect(removed.removedAt).toBeTruthy()

    await OverseasReprocessingSitesPage.restoreInterimSite(orsSiteId, targetId)
    await expect(browser).toHaveUrl(
      expect.stringContaining('/select-overseas-sites')
    )

    await OverseasReprocessingSitesPage.openInterimSiteDisclosure(orsSiteId)
    await expect(
      OverseasReprocessingSitesPage.removeInterimSiteButton(targetId)
    ).toBeExisting()
    await expect(
      OverseasReprocessingSitesPage.restoreInterimSiteButton(targetId)
    ).not.toBeExisting()
  })
})
