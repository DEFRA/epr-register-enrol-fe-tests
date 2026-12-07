import { browser, expect } from '@wdio/globals'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddToAccreditationPage from 'page-objects/add-to-accreditation.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import PayPage, { PAYMENT_OPTIONS } from 'page-objects/pay.page'
// The add-to-accreditation summary's interim section is the update page's,
// with the same test ids, so its interim methods drive both.
import InterimSitesSection from 'page-objects/update-overseas-site.page'

import {
  ADD_OVERSEAS_SITE_TYPE_ID as ADD,
  clearChangeRequests,
  discardOverseasSitesSnapshot,
  orsWorkItemsFor,
  resetOverseasSites,
  setOverseasSiteInterimSites,
  skipUnlessMonorepoRun
} from '../../helpers/monorepo.js'
import { signInAsOperator } from '../../helpers/monorepo-journey.js'
import { reportDetails } from '../../helpers/report-step.js'
import { requireStage } from '../../helpers/require-stage.js'
import { waitForPath } from '../../helpers/wait-for-url.js'
import {
  ORGANISATION_ID,
  ORS,
  OVERSEAS_SITES_PATH
} from '../../fixtures/in-year-update-org.js'

// Runs only against the DEFRA/epr-register-enrol monorepo's local stack:
// npm run test:monorepo (wdio.monorepo.conf.js). Never in CI.
//
// RA-667: adding a registered ORS to the accreditation (RA-492) manages its
// interim sites as changing an approved ORS (RA-682) does. Org 50025's
// registered ORS C is given one interim site, Bruges Depot, for the run.
//
//   1  the summary lists Bruges Depot on one line, with Change | Remove and
//      "Add an interim site"
//   2  change it (country and recycling operations read only): "Changed",
//      and Undo takes the change back
//   3  Remove: "To be removed" and Add, which puts it back
//   4  add Antwerp Depot ("New", Change | Remove); Remove takes it out again;
//      add Liege Depot; remove Bruges Depot
//   5  submit and pay by bank transfer: case management's add-ORS work item
//      carries the add and the removal
//
// The run first deletes 50025's change requests and the case management
// work items they raised, and restores C if a killed run left it changed;
// the after hook puts C back. Nothing is approved.

const BRUGES = {
  siteId: 902513,
  siteNumber: '009',
  country: 'Belgium',
  siteName: 'Bruges Depot',
  addressLine1: '1 Quay Street',
  townOrCity: 'Bruges',
  contactName: 'Alex Morgan',
  contactEmail: 'alex.morgan@example.com',
  contactPhone: '0123456789',
  operationCodes: ['R3', 'R13']
}

describe('RA-667: interim sites when adding a registered ORS to the accreditation @monorepo', () => {
  const progress = {}
  const bruges = `interim-${BRUGES.siteId}`

  async function openSummary() {
    await browser.url(`${OVERSEAS_SITES_PATH}`)
    await ManageOverseasSitesPage.addToAccreditation(ORS.c.siteId)
    await waitForPath(`/add/${ORS.c.siteId}`)
  }

  before(function () {
    skipUnlessMonorepoRun(this)
  })

  before(async () => {
    const cleared = await clearChangeRequests({
      organisationId: ORGANISATION_ID
    })
    const reset = await resetOverseasSites({
      organisationId: ORGANISATION_ID,
      siteIds: [ORS.c.siteId]
    })
    const given = await setOverseasSiteInterimSites({
      organisationId: ORGANISATION_ID,
      siteId: ORS.c.siteId,
      interimSites: [BRUGES]
    })
    progress.prepared = true
    reportDetails(`Prepared organisation ${ORGANISATION_ID}`, {
      ...cleared,
      snapshot: reset.snapshot,
      ...given
    })
    await browser.deleteCookies()
    await signInAsOperator()
  })

  after(async () => {
    if (!progress.prepared) {
      return
    }
    await clearChangeRequests({ organisationId: ORGANISATION_ID })
    await resetOverseasSites({
      organisationId: ORGANISATION_ID,
      siteIds: [ORS.c.siteId]
    })
    await discardOverseasSitesSnapshot(ORGANISATION_ID)
  })

  it("lists C's interim site on the add-to-accreditation summary", async () => {
    await openSummary()

    await expect(AddToAccreditationPage.pageHeading).toHaveText(
      `Add to accreditation: ${ORS.c.siteName} (${ORS.c.orsId})`
    )
    await expect($('[data-testid="interim-sites-heading"]')).toHaveText(
      'Interim sites (1)'
    )
    await expect(InterimSitesSection.interimLine(bruges)).toHaveText(
      'Bruges Depot, Belgium, R3, R13'
    )
    await expect(InterimSitesSection.interimAction(bruges, 'change')).toExist()
    await expect(InterimSitesSection.interimAction(bruges, 'remove')).toExist()
    await expect($('[data-testid="add-interim-site"]')).toHaveText(
      'Add an interim site'
    )
    progress.summary = true
  })

  it('changes it, with its country and recycling operations locked, then undoes the change', async function () {
    requireStage(this, progress, 'summary')
    await InterimSitesSection.changeInterim(bruges)
    await expect($('#country')).toHaveAttribute('readonly')
    await InterimSitesSection.fill({ siteName: 'Bruges Hub' })
    await InterimSitesSection.continue()
    await waitForPath(`/add/${ORS.c.siteId}`)

    await expect(InterimSitesSection.interimState(bruges)).toHaveText('Changed')
    await expect(InterimSitesSection.interimLine(bruges)).toHaveText(
      expect.stringContaining('Bruges Hub, Belgium, R3, R13')
    )
    await InterimSitesSection.undoInterim(bruges)
    await waitForPath(`/add/${ORS.c.siteId}`)
    await expect(InterimSitesSection.interimState(bruges)).not.toExist()
    await expect(InterimSitesSection.interimLine(bruges)).toHaveText(
      'Bruges Depot, Belgium, R3, R13'
    )
    progress.changed = true
  })

  it('removes it and puts it back with Add', async function () {
    requireStage(this, progress, 'changed')
    await InterimSitesSection.removeInterim(bruges)
    await expect(InterimSitesSection.interimState(bruges)).toHaveText(
      'To be removed'
    )
    await expect(
      InterimSitesSection.interimAction(bruges, 'restore')
    ).toHaveText(expect.stringContaining('Add'))
    await expect(
      InterimSitesSection.interimAction(bruges, 'change')
    ).not.toExist()

    await InterimSitesSection.restoreInterim(bruges)
    await expect(InterimSitesSection.interimState(bruges)).not.toExist()
    progress.restored = true
  })

  it('adds an interim site, removes it, adds another and removes the existing one', async function () {
    requireStage(this, progress, 'restored')
    await InterimSitesSection.newInterimSite({
      siteName: 'Antwerp Depot',
      country: 'Belgium',
      codes: ['R13']
    })
    await waitForPath(`/add/${ORS.c.siteId}`)
    const antwerp = await InterimSitesSection.addedInterimKey('Antwerp Depot')
    await expect(InterimSitesSection.interimState(antwerp)).toHaveText('New')
    await expect(InterimSitesSection.interimAction(antwerp, 'change')).toExist()
    await InterimSitesSection.removeInterim(antwerp)
    await expect(InterimSitesSection.interimRows).toBeElementsArrayOfSize(1)

    await InterimSitesSection.newInterimSite({
      siteName: 'Liege Depot',
      country: 'Belgium',
      codes: ['R13']
    })
    await waitForPath(`/add/${ORS.c.siteId}`)
    await InterimSitesSection.removeInterim(bruges)
    await expect($('[data-testid="interim-sites-heading"]')).toHaveText(
      'Interim sites (2)'
    )
    progress.changes = true
  })

  it('submits the add, and case management receives its interim site changes', async function () {
    requireStage(this, progress, 'changes')
    await AddToAccreditationPage.continue()
    await waitForPath('/change-application')
    await expect(
      AccreditationRequestsPage.requestCharge(ORS.c.orsId)
    ).toHaveText('£328.00')
    await AccreditationRequestsPage.continue()
    await waitForPath('/declaration')
    await SubmitApplicationPage.submitApplication()
    await waitForPath('/pay')
    await PayPage.payByBankTransfer(PAYMENT_OPTIONS.cardOrBankTransfer)
    await waitForPath('/bank-transfer')

    const workItems = await orsWorkItemsFor({ organisationId: ORGANISATION_ID })
    reportDetails('Work items', workItems)
    const [added] = workItems
    expect(workItems).toHaveLength(1)
    expect(added.typeId).toBe(ADD)
    expect(Number(added.siteId)).toBe(ORS.c.siteId)
    expect([...added.interimSiteChanges].sort()).toEqual(['add', 'remove'])
  })
})
