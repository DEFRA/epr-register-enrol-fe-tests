import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import {
  DOCKER_ONLY_TAG,
  skipDockerOnlyOnDeployedEnvironment
} from '../helpers/docker-only.js'
import { MANAGE_PATH, ORS } from '../fixtures/manage-exporter-org.js'
import { MANAGE_PATH as NO_OVERSEAS_SITES_MANAGE_PATH } from '../fixtures/no-overseas-sites-org.js'

/**
 * RA-814: "Manage overseas reprocessing sites" shows every ORS in one table -
 * ORS, Status and Actions - instead of the Accredited and Registered
 * tabs. Rows are ordered by ORS ID, tagged Approved (on the accreditation,
 * green) or Registered (grey), with a "Showing {start}-{end} of {total}" line
 * above them. Approved rows keep RA-682's Change and registered rows RA-492's
 * "Add to accreditation". RA-876: each row shows only its ORS's own status,
 * and a row a change holds has one action instead: "View change application"
 * to the draft submission page for the draft, "View and pay" for a
 * submission still to pay for, or "View change application" to the In-year
 * change applications list filtered to its reference. The Add buttons, Remove and a
 * registered site's Change in the design are for later tickets, so must not
 * show. RA-676's Withdraw shows only on an approved ORS with no active item
 * (see monorepo/withdraw-accredited-ors.monorepo.js).
 *
 * Read-only, against the backend's dev seed (see ra-425's header):
 *   - org 50018 (test/fixtures/manage-exporter-org.js): ORSs 001-003
 *     approved, each held by a submitted ORS update in RA-697's change
 *     request seed (queried, submitted and updated items), so Submitted; 004
 *     Dragon registered and in the accreditation's in-progress request.
 *     RA-682's update-accredited-ors monorepo spec covers Change;
 *   - org 50022 (test/fixtures/no-overseas-sites-org.js): registered, with
 *     no ORSs at all.
 * RA-425 covers each row's site details and interim sites, RA-492 adding a
 * registered site from the table and RA-697 the registration-only table.
 * Paging is covered by the frontend's page tests: no seeded org has more than
 * ten sites.
 *
 * Docker-only because deployed environments have no such seed.
 */

const OVERSEAS_SITES_PATH = `${MANAGE_PATH}/overseas-sites`
const APPROVED = [ORS.rotterdam, ORS.bharat, ORS.berlin]

const urlEndingWith = (path) =>
  expect.stringMatching(new RegExp(`${path.replaceAll('/', '\\/')}(\\?.*)?$`))

describe(`RA-814: one table of overseas reprocessing sites ${DOCKER_ONLY_TAG}`, () => {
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
  })

  afterEach(async () => {
    await LoginPage.signOut()
  })

  describe('An exporter with approved and registered sites', () => {
    beforeEach(async () => {
      await ManageOverseasSitesPage.open(OVERSEAS_SITES_PATH)
      await ManageOverseasSitesPage.pageHeading.waitForDisplayed()
    })

    it('lists every site in one table, by ORS ID, with no tabs', async () => {
      const page = ManageOverseasSitesPage
      await expect(page.intro).toHaveText(
        'Add new overseas reprocessing sites, change site details, withdraw sites from your accreditation and view or pay for your applications.'
      )
      await expect(page.anyTabs).not.toBeExisting()
      await expect(page.table).toBeDisplayed()
      expect(await page.columnHeadings()).toEqual(['ORS', 'Status', 'Actions'])
      await expect(page.countLine).toHaveText('Showing 1-4 of 4')
      await expect(page.pagination).not.toBeExisting()
      expect(await page.rowOrsIds()).toEqual(['001', '002', '003', '004'])
    })

    // RA-876: every site here is in a change, but shows only its own status.
    it('tags each site with its own status only, though each is in a change', async () => {
      const page = ManageOverseasSitesPage
      for (const siteId of APPROVED) {
        await expect(page.orsStatusTag(siteId)).toHaveText('Approved')
        await expect(page.orsStatusTag(siteId)).toHaveElementClass(
          'govuk-tag--green'
        )
        await expect(page.siteStatusCell(siteId)).toHaveText('Approved')
      }
      await expect(page.orsStatusTag(ORS.dragon)).toHaveText('Registered')
      await expect(page.orsStatusTag(ORS.dragon)).toHaveElementClass(
        'govuk-tag--grey'
      )
      await expect(page.anyChangeStatusTag).not.toBeExisting()
    })

    it('offers each row its own actions, and none the page does not support yet', async () => {
      const page = ManageOverseasSitesPage
      // Approved rows: each is in a submitted ORS update, so no Change or
      // Withdraw (RA-676: only an ORS with no active item offers it). The
      // seed's submissions are all paid, so RA-876's one action is "View
      // change application", to the In-year change applications list
      // filtered to the submission's reference. Without case management (this
      // repo's sandbox) a submission may have no reference, and then the list
      // is unfiltered.
      for (const siteId of APPROVED) {
        await expect(page.viewRequestLink(siteId)).toHaveText(
          expect.stringContaining('View change application')
        )
        await expect(page.viewRequestLink(siteId)).toHaveAttribute(
          'href',
          expect.stringMatching(
            new RegExp(`${MANAGE_PATH}/change-requests(\\?reference=.+)?$`)
          )
        )
        await expect(page.payRequestLink(siteId)).not.toBeExisting()
        await expect(page.changeSiteLink(siteId)).not.toBeExisting()
        await expect(page.withdrawSiteLink(siteId)).not.toBeExisting()
        await expect(page.addToAccreditationButton(siteId)).not.toBeExisting()
      }

      // Dragon is in the accreditation's in-progress request: "View change
      // application" to the draft submission page. Its hidden text names the
      // site for screen readers.
      await expect(page.viewRequestLink(ORS.dragon)).toHaveText(
        expect.stringContaining('View change application')
      )
      await expect(page.viewRequestLink(ORS.dragon)).toHaveAttribute(
        'href',
        urlEndingWith(`${MANAGE_PATH}/change-application`)
      )
      await expect(page.addToAccreditationButton(ORS.dragon)).not.toBeExisting()
      // A registered site's Change is RA-683's.
      await expect(page.changeSiteLink(ORS.dragon)).not.toBeExisting()

      // Remove is for a later ticket. RA-659: Add a new overseas reprocessing
      // site shows.
      for (const text of await page.controlTexts()) {
        expect(text).not.toMatch(
          /^(Withdraw|Remove|Pay for this application|View this application)\b/
        )
      }
    })

    // User, 2026-11-27: with sites pending and a request ready to submit, the
    // requests banner shows instead of the pending banner, not beside it.
    // RA-876: the banner's copy is Figma's.
    it('shows the requests banner, not the pending banner as well', async () => {
      const page = ManageOverseasSitesPage
      await expect(page.requestsBanner).toBeDisplayed()
      await expect(page.requestsBanner).toHaveText(
        expect.stringContaining('In-year change application')
      )
      await expect(page.requestsBanner).toHaveText(
        expect.stringContaining(
          'There’s currently a change application ready to submit.'
        )
      )
      await expect(page.viewRequestsLink).toHaveText('View change application')
      await expect(page.pendingChangeBanner).not.toBeExisting()
    })
  })

  describe('An exporter with no overseas sites', () => {
    it('says so instead of showing a table', async () => {
      await OperatorPage.open()
      await OperatorPage.navigateToNoOverseasSitesOrg()
      await expect(browser).toHaveUrl(
        urlEndingWith(NO_OVERSEAS_SITES_MANAGE_PATH)
      )
      await ManageRegistrationAccreditationPage.openManageOverseasSites()

      const page = ManageOverseasSitesPage
      await expect(browser).toHaveUrl(
        urlEndingWith(`${NO_OVERSEAS_SITES_MANAGE_PATH}/overseas-sites`)
      )
      await expect(page.pageHeading).toHaveText(
        'Manage overseas reprocessing sites'
      )
      await expect(page.intro).toHaveText(
        'Add new overseas reprocessing sites, change site details and view your applications.'
      )
      await expect(page.emptyMessage).toHaveText(
        'You have no overseas reprocessing sites.'
      )
      await expect(page.table).not.toBeExisting()
      await expect(page.countLine).not.toBeExisting()
      await expect(page.pagination).not.toBeExisting()
      await expect(page.anyTabs).not.toBeExisting()
      await expect(page.returnToHomeLink).toBeDisplayed()
    })
  })
})
