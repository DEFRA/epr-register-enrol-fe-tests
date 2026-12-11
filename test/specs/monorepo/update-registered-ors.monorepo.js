import { browser, expect } from '@wdio/globals'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsSiteContactPage from 'page-objects/add-ors-site-contact.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import ChangeRequestsPage from 'page-objects/change-requests.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import NewOrsCheckAnswersPage from 'page-objects/new-ors-check-answers.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import UpdateRegisteredOrsDetailsPage from 'page-objects/update-registered-ors-details.page'

import {
  clearChangeRequests,
  discardOverseasSitesSnapshot,
  orsWorkItemsFor,
  resetOverseasSites,
  setOverseasSiteContact,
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
// RA-683: an operator changes a registered ORS's details and submits. The
// steps up to the change application run in CI in
// test/serial-specs/ra-683-update-registered-ors.e2e.js. This spec keeps what needs
// the real case management services:
//
//   AC03/AC05  submit it: declaration, no payment page, the submitted page
//   AC06       case management holds it as an uncharged "update-overseas-site"
//              work item for a registered ORS (selected false), with no
//              accreditation application
//   AC06       Submitted on the manage ORS page, with no Change link
//   RA-683     View on the in-year change applications list shows the
//              details the operator changed, not the ORS's own: the ORS
//              starts with no contact name, email or phone, and the
//              operator fills in all three
//
// The run first deletes 50025's change requests (and their case management
// work items), so check nobody is testing on 50025 by hand before running it.

const RENAMED = 'Ghent Recycling Renamed NV'
const CONTACT = {
  name: 'Reproduction Contact',
  email: 'reproduction.contact@example.com',
  phone: '+32 9 555 0100'
}
const UPDATE_OVERSEAS_SITE_TYPE_ID = 'update-overseas-site'
const SUBMISSION_REFERENCE = /^SUB-\d{4}-\d{4,}$/

describe('RA-683: update a registered ORS and submit it @monorepo', () => {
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
      siteIds: [ORS.c.siteId]
    })
    await discardOverseasSitesSnapshot(ORGANISATION_ID)
    // QA's reproduction: the contact details go from blank to a value.
    await setOverseasSiteContact({
      organisationId: ORGANISATION_ID,
      siteId: ORS.c.siteId,
      contactName: null,
      contactEmail: null,
      contactPhone: null
    })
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

  it('AC03/AC05: submits the change with no payment page', async () => {
    await browser.url(OVERSEAS_SITES_PATH)
    await ManageOverseasSitesPage.clickAndWaitForNextPage(
      ManageOverseasSitesPage.changeSiteLink(ORS.c.siteId)
    )
    await UpdateRegisteredOrsDetailsPage.change('site-name')
    await AddOrsSiteNamePage.enterSiteName(RENAMED)
    await AddOrsSiteNamePage.continue()
    await waitForPath('/check-your-answers')
    await NewOrsCheckAnswersPage.change('contact-name')
    await waitForPath('/contact-details')
    await AddOrsSiteContactPage.enterContactDetails({
      name: CONTACT.name,
      email: CONTACT.email,
      phone: CONTACT.phone
    })
    await AddOrsSiteContactPage.continue()
    await waitForPath('/check-your-answers')
    await NewOrsCheckAnswersPage.continue()
    await waitForPath('/change-application')
    await expect(AccreditationRequestsPage.chargeInset).not.toExist()

    await AccreditationRequestsPage.continue()
    await waitForPath('/declaration')
    await SubmitApplicationPage.submitApplication()
    await waitForPath('/submitted')
    progress.submitted = true
  })

  it('AC06: shows it Submitted, as an uncharged registered ORS update in case management', async function () {
    requireStage(this, progress, 'submitted')
    await browser.url(OVERSEAS_SITES_PATH)
    await expect(
      ManageOverseasSitesPage.siteStatusCell(ORS.c.siteId)
    ).toHaveText(expect.stringContaining('Submitted'))
    await expect(
      ManageOverseasSitesPage.changeSiteLink(ORS.c.siteId)
    ).not.toExist()

    const workItem = await browser.waitUntil(
      async () =>
        (
          await orsWorkItemsFor({
            organisationId: ORGANISATION_ID,
            typeIds: [UPDATE_OVERSEAS_SITE_TYPE_ID]
          })
        ).find((w) => w.orsId === ORS.c.orsId),
      {
        timeout: 30000,
        timeoutMsg: `Case management raised no work item for ORS ${ORS.c.orsId}`
      }
    )
    reportDetails('Registered ORS update work item', workItem)
    expect(workItem.stateId).toBe('submitted')
    expect(workItem.selected).toBe(false)
    expect(workItem.chargePence).toBe(0)
    expect(workItem.submissionReference).toMatch(SUBMISSION_REFERENCE)
  })

  it('View on the in-year change applications list shows the changed details', async function () {
    requireStage(this, progress, 'submitted')
    await browser.url(`${MANAGE_PATH}/change-requests`)
    let itemId
    for (const id of await ChangeRequestsPage.rowItemIds()) {
      if (
        (await ChangeRequestsPage.orsId(id).getText()).trim() === ORS.c.orsId
      ) {
        itemId = id
        break
      }
    }
    // wdio's expect takes no message argument, so name the ORS in the failure.
    if (!itemId) {
      throw new Error(`No in-year change row for ORS ${ORS.c.orsId}`)
    }

    await ChangeRequestsPage.openItem(itemId)
    await waitForPath(`/change-requests/${itemId}`)
    await expect(ChangeRequestDetailPage.pageHeading).toHaveText(
      expect.stringContaining(RENAMED)
    )
    await expect(ChangeRequestDetailPage.rowValue('site-name')).toHaveText(
      RENAMED
    )
    await expect(ChangeRequestDetailPage.rowValue('contact-name')).toHaveText(
      CONTACT.name
    )
    await expect(ChangeRequestDetailPage.rowValue('contact-phone')).toHaveText(
      CONTACT.phone
    )
    await expect(ChangeRequestDetailPage.rowValue('contact-email')).toHaveText(
      CONTACT.email
    )
  })
})
