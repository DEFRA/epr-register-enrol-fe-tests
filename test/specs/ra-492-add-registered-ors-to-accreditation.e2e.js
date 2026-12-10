import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import AddToAccreditationPage from 'page-objects/add-to-accreditation.page'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddOrsBaselCodesPage from 'page-objects/add-ors-basel-codes.page'
import AddOrsRepatriatedLoadsPage from 'page-objects/add-ors-repatriated-loads.page'
import BesEvidencePage from 'page-objects/bes-evidence.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import PayPage, { PAYMENT_OPTIONS } from 'page-objects/pay.page'
import InYearBankTransferPage from 'page-objects/in-year-bank-transfer.page'
import { assertEligiblePersonWording } from '../helpers/declaration.js'
import {
  addSiteToChangeRequest,
  getAccreditationChanges,
  patchChangeRequestSite,
  getOverseasSites
} from '../helpers/case-management.js'
import {
  DOCKER_ONLY_TAG,
  skipDockerOnlyOnDeployedEnvironment
} from '../helpers/docker-only.js'
import { readSeededYear } from '../helpers/seeded-year.js'
import { waitForUrl } from '../helpers/wait-for-url.js'
import {
  ORGANISATION_ID,
  ORGANISATION_NAME,
  MATERIAL,
  MANAGE_PATH,
  OVERSEAS_SITES_PATH,
  ORS,
  accreditationApplicationId
} from '../fixtures/in-year-change-org.js'

// RA-492: an operator with a Granted accreditation applies, in-year, to add
// ORSs from their registered list to it. This proves end to end what the
// backend's and frontend's unit tests cannot on their own: that RA-425's
// manage pages really offer the in-year route for an approved accreditation;
// that the summary built from the real ORS record locks what is already
// recorded and asks only for what is missing (AC01/AC02); that the charge the
// operator reviews is £328.00 per site across a multi-site request
// (AC03/AC04/AC10); that the declaration refuses an empty name and job
// title, saves for later and resumes from the manage page, then submits the
// request (AC05/AC07) and reaches the bank transfer payment page; and that
// afterwards the sites show as pending and cannot be added again, neither
// through the UI nor the API (AC08/AC09). The API also refuses a
// never-registered site and a change to a field already recorded on the ORS.
//
// Owns org 50019 (test/fixtures/in-year-change-org.js), whose current-year
// Approved Plastic accreditation is seeded by the backend's
// DevExporterAccreditationSeedService (DevSeedData__ManageExporterEnabled in
// docker/config), alongside RA-425's org 50018, which this spec leaves alone.
// ORS 001 is accredited, and ORS 008 (901913) was never registered, so it
// is not listed and cannot be added. Its registered-only sites:
//   901910 / ORS 005 - France, complete: every lockable field recorded
//   901911 / ORS 006 - India, country only: coordinates, R code and (RA-667)
//                      Basel/OECD codes and rejected-loads arrangements
//                      missing, and outside the EU/OECD, so BES evidence is
//                      required. RA-667: conditions of export apply to steel
//                      and aluminium only, so this Plastic accreditation is
//                      never asked them and they can't excuse the evidence
//   901914 / ORS 009 - Netherlands, complete, with an interim site (RA-739):
//                      left alone here, for adding two complete sites in demos
//   901912 / ORS 007 - left alone, to prove an untouched site stays addable
// Submitting is one-way (there is no reset endpoint), so the `it()` blocks
// below run in file order against the one request they build up, as
// ra-481-section-lock.e2e.js does with its org.
describe(`RA-492: add a registered ORS to a granted accreditation ${DOCKER_ONLY_TAG}`, () => {
  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  const completeSite = ORS.lyon
  const incompleteSite = ORS.delhi
  const untouchedSite = ORS.izmir
  // Set by the first beforeEach: the seeded accreditation's id, and the base
  // path of the RA-492 change-request pages it keys.
  let applicationId
  let changePath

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
    if (!applicationId) {
      const year = await readSeededYear({
        managePath: MANAGE_PATH,
        organisationName: ORGANISATION_NAME,
        material: MATERIAL
      })
      applicationId = accreditationApplicationId(year)
      changePath = `/accreditation/manage-overseas-sites/${applicationId}`
    }
  })

  afterEach(async () => {
    await LoginPage.signOut()
  })

  // The way in: the operator page stands in for Re/Ex's material page, which
  // links to RA-425's manage page, whose card opens the ORS page.
  async function openManageOverseasSites() {
    await OperatorPage.open()
    await OperatorPage.navigateToInYearChangeOrg()
    await ManageRegistrationAccreditationPage.openManageOverseasSites()
    await expect(ManageOverseasSitesPage.pageHeading).toHaveText(
      'Manage overseas reprocessing sites'
    )
    expect(new URL(await browser.getUrl()).pathname).toBe(OVERSEAS_SITES_PATH)
  }

  async function waitForPath(suffix, { timeout = 30000 } = {}) {
    await waitForUrl(
      (url) => new URL(url).pathname.endsWith(suffix),
      `Did not reach ${suffix}`,
      { timeout }
    )
  }

  // Opens the incomplete site's BES upload, submits the fixture and waits for
  // the status page, which polls until the virus scan completes, to return
  // to the summary.
  async function uploadBesEvidence() {
    await AddToAccreditationPage.openRowAction('bes-evidence')
    await waitForPath(`/add/${incompleteSite.siteId}/bes-evidence`)
    await BesEvidencePage.submitUpload('business-plan.pdf')
    await waitForPath(`/add/${incompleteSite.siteId}`, { timeout: 60000 })
  }

  it('AC01/AC03/AC04: adds a complete registered ORS, with its recorded fields locked, and shows a £328.00 charge', async () => {
    await openManageOverseasSites()

    // RA-814's one table, by ORS id: only ORS 001 is on the accreditation.
    expect(await ManageOverseasSitesPage.rowOrsIds()).toEqual([
      ORS.hamburg.orsId,
      ORS.lyon.orsId,
      ORS.delhi.orsId,
      ORS.izmir.orsId,
      ORS.rotterdam.orsId
    ])
    await expect(
      ManageOverseasSitesPage.orsStatusTag(ORS.hamburg.siteId)
    ).toHaveText('Approved')
    for (const { siteId } of [completeSite, incompleteSite, untouchedSite]) {
      await expect(ManageOverseasSitesPage.orsStatusTag(siteId)).toHaveText(
        'Registered'
      )
      await expect(
        ManageOverseasSitesPage.addToAccreditationButton(siteId)
      ).toBeDisplayed()
    }
    // ORS 001 is already accredited, so it is not offered again; its only
    // action is RA-682's Change.
    await expect(
      ManageOverseasSitesPage.addToAccreditationButton(ORS.hamburg.siteId)
    ).not.toExist()
    await expect(
      ManageOverseasSitesPage.changeSiteLink(ORS.hamburg.siteId)
    ).toBeDisplayed()
    // A never-registered site is not listed.
    await expect(
      ManageOverseasSitesPage.siteRow(ORS.valencia.siteId)
    ).not.toExist()

    await ManageOverseasSitesPage.addToAccreditation(completeSite.siteId)
    await waitForPath(`/add/${completeSite.siteId}`)

    // "Add to accreditation: {site name} ({ORS id})" - the existing ORS id.
    await expect(AddToAccreditationPage.pageHeading).toHaveText(
      new RegExp(`^Add to accreditation: .+ \\(${completeSite.orsId}\\)$`)
    )
    await expect(AddToAccreditationPage.pageCaption).toHaveText(
      expect.stringContaining(ORGANISATION_NAME)
    )
    // Already recorded on the ORS, so locked: shown, but with no action.
    // RA-667: its Basel/OECD codes and rejected-loads arrangements too.
    for (const rowId of [
      'location',
      'coordinates',
      'recycling-operation',
      'basel-codes',
      'repatriated-loads'
    ]) {
      await expect(AddToAccreditationPage.row(rowId)).toBeDisplayed()
      await expect(AddToAccreditationPage.rowAction(rowId)).not.toExist()
      await expect(AddToAccreditationPage.rowMissingTag(rowId)).not.toExist()
    }
    // RA-667: conditions of export apply to steel and aluminium only.
    await expect(
      AddToAccreditationPage.row('conditions-of-export')
    ).not.toExist()

    await AddToAccreditationPage.continue()
    await waitForPath('/change-application')
    // RA-659: the change application is on the registration's manage path.
    expect(new URL(await browser.getUrl()).pathname).toBe(
      `${MANAGE_PATH}/change-application`
    )

    await expect(AccreditationRequestsPage.pageHeading).toHaveText(
      'In-year change application'
    )
    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      1
    )
    await expect(
      AccreditationRequestsPage.requestSiteName(completeSite.orsId)
    ).toHaveText(expect.stringContaining(`(${completeSite.orsId})`))
    await expect(
      AccreditationRequestsPage.requestType(completeSite.orsId)
    ).toHaveText('Add registered ORS to accreditation')
    await expect(AccreditationRequestsPage.status).toHaveText('Draft')
    await expect(
      AccreditationRequestsPage.requestCharge(completeSite.orsId)
    ).toHaveText('£328.00')
    await expect(AccreditationRequestsPage.chargeEach).toHaveText(
      expect.stringContaining('is charged at £328.00.')
    )
    await expect(AccreditationRequestsPage.chargeInset).toHaveText(
      expect.stringContaining(
        'Payment details will be given after the application is submitted to the regulator.'
      )
    )
    await expect(AccreditationRequestsPage.chargeTotal).toHaveText('£328.00')
  })

  it('AC10/AC02/AC01: "Add to this application" adds a second ORS, which cannot continue until its missing information is added', async () => {
    await openManageOverseasSites()

    // f12: the unsubmitted request is signposted from the manage page.
    await expect(ManageOverseasSitesPage.requestsBanner).toHaveText(
      expect.stringContaining(
        'There’s currently a change application ready to submit.'
      )
    )
    await ManageOverseasSitesPage.viewRequests()
    await waitForPath('/change-application')

    // RA-659: the old accreditation-keyed URL lands on the same page.
    await browser.url(
      `/accreditation/manage-overseas-sites/${applicationId}/requests`
    )
    await waitForPath(`${MANAGE_PATH}/change-application`)

    // Back to the first page of RA-814's table, with no anchor.
    await AccreditationRequestsPage.addAnotherRequest()
    const { pathname, search, hash } = new URL(await browser.getUrl())
    expect(pathname).toBe(OVERSEAS_SITES_PATH)
    expect(search).toBe('')
    expect(hash).toBe('')

    // The site already in the request is resumed, not added twice. RA-876: it
    // keeps its own status.
    await expect(
      ManageOverseasSitesPage.orsStatusTag(completeSite.siteId)
    ).toHaveText('Registered')
    await expect(
      ManageOverseasSitesPage.addToAccreditationButton(completeSite.siteId)
    ).not.toExist()
    await expect(
      ManageOverseasSitesPage.viewRequestLink(completeSite.siteId)
    ).toBeDisplayed()

    await ManageOverseasSitesPage.addToAccreditation(incompleteSite.siteId)
    await waitForPath(`/add/${incompleteSite.siteId}`)

    // Country (India) is on the ORS so stays locked; the rest were never
    // filled, so they are flagged and offered as "Add information".
    await expect(AddToAccreditationPage.rowAction('location')).not.toExist()
    for (const rowId of [
      'coordinates',
      'recycling-operation',
      'basel-codes',
      'repatriated-loads'
    ]) {
      await expect(AddToAccreditationPage.rowMissingTag(rowId)).toHaveText(
        'Missing information'
      )
      await expect(AddToAccreditationPage.rowAction(rowId)).toHaveText(
        expect.stringContaining('Add information')
      )
    }

    // AC02: continuing with missing information is refused, naming each gap.
    await AddToAccreditationPage.continue()
    await expect(AddToAccreditationPage.errorSummary).toBeDisplayed()
    for (const [rowId, message] of [
      ['coordinates', 'Add the coordinates'],
      ['recycling-operation', 'Add the recycling operation'],
      ['basel-codes', 'Add the Basel Convention and OECD codes'],
      [
        'repatriated-loads',
        'Add the arrangements for rejected or returned loads'
      ],
      ['bes-evidence', 'Upload evidence of broadly equivalent standards']
    ]) {
      await expect(AddToAccreditationPage.errorSummaryItem(rowId)).toHaveText(
        message
      )
      await expect(AddToAccreditationPage.rowError(rowId)).toBeDisplayed()
    }
    expect(new URL(await browser.getUrl()).pathname).toMatch(
      new RegExp(`/add/${incompleteSite.siteId}$`)
    )
    // RA-667: Plastic is never asked about conditions of export: no row, no
    // error, and its step goes straight back to the summary.
    await expect(
      AddToAccreditationPage.row('conditions-of-export')
    ).not.toExist()
    await expect(
      AddToAccreditationPage.errorSummaryItem('conditions-of-export')
    ).not.toExist()
    await browser.url(
      `/accreditation/manage-overseas-sites/${applicationId}/add/${incompleteSite.siteId}/conditions-of-export`
    )
    await waitForPath(`/add/${incompleteSite.siteId}`)

    // AC01: complete the missing information.
    await AddToAccreditationPage.openRowAction('coordinates')
    await waitForPath(`/add/${incompleteSite.siteId}/location`)
    await expect(AddOrsSiteLocationPage.lockedCountry).toHaveText(
      expect.stringContaining('India')
    )
    await AddOrsSiteLocationPage.coordinatesInput.setValue('19.0760, 72.8777')
    await AddOrsSiteLocationPage.continue()
    await waitForPath(`/add/${incompleteSite.siteId}`)
    // Supplied in this request, so now editable as "Change".
    await expect(AddToAccreditationPage.rowAction('coordinates')).toHaveText(
      expect.stringContaining('Change')
    )
    await expect(
      AddToAccreditationPage.rowMissingTag('coordinates')
    ).not.toExist()

    await AddToAccreditationPage.openRowAction('recycling-operation')
    await waitForPath(`/add/${incompleteSite.siteId}/recycling-operation`)
    await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
    await AddOrsRecyclingOperationPage.continue()
    await waitForPath(`/add/${incompleteSite.siteId}`)

    // RA-667: the application journey's Basel/OECD codes page, up to three
    // codes, then its rejected-loads page with the 500-word limit.
    await AddToAccreditationPage.openRowAction('basel-codes')
    await waitForPath(`/add/${incompleteSite.siteId}/basel-codes`)
    await AddOrsBaselCodesPage.enterCodes(['A1181', 'GC030', 'B3011'])
    await expect(AddOrsBaselCodesPage.addCodeButton).not.toExist()
    await AddOrsBaselCodesPage.continue()
    await waitForPath(`/add/${incompleteSite.siteId}`)
    await expect(AddToAccreditationPage.rowValue('basel-codes')).toHaveText(
      'A1181, GC030, B3011'
    )
    await expect(AddToAccreditationPage.rowAction('basel-codes')).toHaveText(
      expect.stringContaining('Change')
    )

    await AddToAccreditationPage.openRowAction('repatriated-loads')
    await waitForPath(`/add/${incompleteSite.siteId}/rejected-loads`)
    await AddOrsRepatriatedLoadsPage.enterDescription(
      Array(501).fill('word').join(' ')
    )
    await AddOrsRepatriatedLoadsPage.continue()
    await expect(AddOrsRepatriatedLoadsPage.errorSummary).toBeDisplayed()
    await AddOrsRepatriatedLoadsPage.enterDescription(
      'Rejected loads are returned to the UK exporter by sea.'
    )
    await AddOrsRepatriatedLoadsPage.continue()
    await waitForPath(`/add/${incompleteSite.siteId}`)
    await expect(
      AddToAccreditationPage.rowValue('repatriated-loads')
    ).toHaveText('Rejected loads are returned to the UK exporter by sea.')
    await expect(
      AddToAccreditationPage.rowMissingTag('repatriated-loads')
    ).not.toExist()

    // RA-667: outside the EU and OECD, and with no conditions of export to
    // meet, BES evidence is required.
    await expect(
      AddToAccreditationPage.rowMissingTag('bes-evidence')
    ).toHaveText('Missing information')

    await uploadBesEvidence()
    await expect(
      AddToAccreditationPage.rowMissingTag('bes-evidence')
    ).not.toExist()
    const fileIds = await AddToAccreditationPage.besEvidenceFileIds()
    expect(fileIds).toHaveLength(1)
    await expect(
      AddToAccreditationPage.besEvidenceFilename(fileIds[0])
    ).toHaveText(expect.stringContaining('business-plan'))

    // AC01 correction route: deleting the only file makes the evidence
    // missing again, so it has to be re-uploaded before the site can continue.
    await AddToAccreditationPage.deleteBesFile(fileIds[0])
    await waitForPath(`/add/${incompleteSite.siteId}`)
    await expect(
      AddToAccreditationPage.besEvidenceRows
    ).toBeElementsArrayOfSize(0)
    await expect(
      AddToAccreditationPage.rowMissingTag('bes-evidence')
    ).toHaveText('Missing information')
    await expect(AddToAccreditationPage.rowAction('bes-evidence')).toHaveText(
      expect.stringContaining('Add information')
    )

    await uploadBesEvidence()
    await expect(
      AddToAccreditationPage.rowMissingTag('bes-evidence')
    ).not.toExist()
    await expect(
      AddToAccreditationPage.besEvidenceRows
    ).toBeElementsArrayOfSize(1)

    await AddToAccreditationPage.continue()
    await waitForPath('/change-application')

    // AC04: two new ORSs at £328.00 each.
    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      2
    )
    await expect(
      AccreditationRequestsPage.requestRow(incompleteSite.orsId)
    ).toBeDisplayed()
    await expect(
      AccreditationRequestsPage.requestCharge(incompleteSite.orsId)
    ).toHaveText('£328.00')
    await expect(AccreditationRequestsPage.chargeTotal).toHaveText('£656.00')
  })

  it('AC05/AC07: the declaration submits the request without accrediting the sites, then shows the £656.00 bank transfer', async () => {
    const sitesBefore = await getOverseasSites(ORGANISATION_ID, applicationId)

    await openManageOverseasSites()
    await ManageOverseasSitesPage.viewRequests()
    await waitForPath('/change-application')
    await AccreditationRequestsPage.continue()
    await waitForPath('/declaration')

    await assertEligiblePersonWording(SubmitApplicationPage)

    // The declaration's own validation: nothing submits without a name and
    // job title.
    await SubmitApplicationPage.confirmAndSubmit()
    await waitForPath('/declaration')
    await expect(SubmitApplicationPage.errorSummary).toBeDisplayed()
    for (const message of ['Enter your full name', 'Enter your job title']) {
      await expect(SubmitApplicationPage.errorSummary).toHaveText(
        expect.stringContaining(message)
      )
    }
    await expect(SubmitApplicationPage.fullNameError).toHaveText(
      expect.stringContaining('Enter your full name')
    )
    await expect(SubmitApplicationPage.jobTitleError).toHaveText(
      expect.stringContaining('Enter your job title')
    )

    // "Save and come back later" leaves the request in progress, and the
    // manage page's banner resumes it.
    await SubmitApplicationPage.saveAndComeBackLater()
    await waitForPath(OVERSEAS_SITES_PATH)
    await expect(ManageOverseasSitesPage.requestsBanner).toHaveText(
      expect.stringContaining(
        'There’s currently a change application ready to submit.'
      )
    )
    expect(
      (await getAccreditationChanges(ORGANISATION_ID, applicationId))
        .activeRequest.status
    ).toBe('InProgress')
    await ManageOverseasSitesPage.viewRequests()
    await waitForPath('/change-application')
    await AccreditationRequestsPage.continue()
    await waitForPath('/declaration')

    await SubmitApplicationPage.submitApplication()
    // A charged change asks how to pay (RA-600); bank transfer goes on to /bank-transfer.
    await waitForPath('/pay')
    await PayPage.payByBankTransfer(PAYMENT_OPTIONS.cardOrBankTransfer)
    await waitForPath('/bank-transfer')

    await expect(InYearBankTransferPage.pageHeading).toHaveText(
      'Pay by bank transfer'
    )
    await expect(InYearBankTransferPage.bankAmount).toHaveText('£656.00')

    // AC07: Submitted, against the existing ORS records and ids.
    const changes = await getAccreditationChanges(
      ORGANISATION_ID,
      applicationId
    )
    const [request] = changes.requests
    expect(request.status).toBe('Submitted')
    expect(
      request.sites.map(({ siteId, orsId }) => ({ siteId, orsId }))
    ).toEqual(expect.arrayContaining([completeSite, incompleteSite]))
    expect(request.sites).toHaveLength(2)
    expect(request.charge.totalPence).toBe(65600)
    // RA-697: the items later screens read.
    for (const item of request.sites) {
      expect(item).toEqual(
        expect.objectContaining({
          itemId: expect.stringMatching(/^[0-9a-f-]{36}$/),
          changeType: 'add-overseas-site',
          status: 'Submitted',
          validFrom: null,
          withdrawnAt: null
        })
      )
    }
    expect(request.tonnageBandUpgrade).toBeNull()

    // The approved accreditation is untouched: no new ORS record, and the
    // submitted sites are still only registered until the regulator approves.
    const sitesAfter = await getOverseasSites(ORGANISATION_ID, applicationId)
    expect(sitesAfter).toEqual(sitesBefore)
    for (const { siteId } of [completeSite, incompleteSite]) {
      expect(
        changes.sites.find((site) => site.siteId === siteId).accreditationStatus
      ).toBe('Registered')
    }
  })

  it('AC08/AC09: submitted sites show as pending and cannot be added again', async () => {
    await openManageOverseasSites()

    await expect(ManageOverseasSitesPage.pendingChangeBanner).toBeDisplayed()
    await expect(ManageOverseasSitesPage.requestsBanner).not.toExist()

    // AC08: only what is on the accreditation is Approved, so a submitted
    // site is not Approved, but tagged pending and no longer addable, until the
    // regulator decides. RA-876: it shows only its own status, Registered.
    await expect(
      ManageOverseasSitesPage.orsStatusTag(ORS.hamburg.siteId)
    ).toHaveText('Approved')
    for (const { siteId } of [completeSite, incompleteSite]) {
      await expect(ManageOverseasSitesPage.siteRow(siteId)).toBeDisplayed()
      await expect(ManageOverseasSitesPage.orsStatusTag(siteId)).toHaveText(
        'Registered'
      )
      await expect(
        ManageOverseasSitesPage.addToAccreditationButton(siteId)
      ).not.toExist()
      // RA-659: the request is still to pay for (bank transfer), so its rows
      // link to it to pay. RA-876: "View and pay", back to this page.
      await expect(ManageOverseasSitesPage.payRequestLink(siteId)).toHaveText(
        expect.stringContaining('View and pay')
      )
      await expect(
        ManageOverseasSitesPage.payRequestLink(siteId)
      ).toHaveAttribute(
        'href',
        expect.stringMatching(
          /\/change-applications\/[^/?]+\?from=overseas-sites$/
        )
      )
    }

    // A registered site outside the submitted request is still addable.
    await expect(
      ManageOverseasSitesPage.addToAccreditationButton(untouchedSite.siteId)
    ).toBeDisplayed()

    // AC09: the summary for a pending site is not reachable by URL...
    await browser.url(`${changePath}/add/${completeSite.siteId}`)
    await waitForPath(OVERSEAS_SITES_PATH)
    await expect(ManageOverseasSitesPage.pendingChangeBanner).toBeDisplayed()

    // ...and the backend refuses to add it to a new request.
    expect(
      await addSiteToChangeRequest(
        ORGANISATION_ID,
        applicationId,
        completeSite.siteId
      )
    ).toBe(409)
    // ...as it does an ORS already on the accreditation.
    expect(
      await addSiteToChangeRequest(
        ORGANISATION_ID,
        applicationId,
        ORS.hamburg.siteId
      )
    ).toBe(409)
    // ...and has never heard of a site that was never registered.
    expect(
      await addSiteToChangeRequest(
        ORGANISATION_ID,
        applicationId,
        ORS.valencia.siteId
      )
    ).toBe(404)

    // Fields already recorded on the ORS are locked server-side too: adding
    // the untouched site to a new request is allowed (201: added), but changing its
    // recorded country and coordinates is refused, and nothing changes.
    expect(
      await addSiteToChangeRequest(
        ORGANISATION_ID,
        applicationId,
        untouchedSite.siteId
      )
    ).toBe(201)
    const refused = await patchChangeRequestSite(
      ORGANISATION_ID,
      applicationId,
      untouchedSite.siteId,
      { country: 'Greece', coordinates: '39.0742, 21.8243' }
    )
    expect(refused.statusCode).toBe(400)
    expect(Object.keys(refused.body.errors)).toEqual(
      expect.arrayContaining(['country', 'coordinates'])
    )
    const { activeRequest } = await getAccreditationChanges(
      ORGANISATION_ID,
      applicationId
    )
    const izmir = activeRequest.sites.find(
      ({ siteId }) => siteId === untouchedSite.siteId
    )
    expect(izmir.effective.country).toBe('Turkey')
    expect(izmir.effective.coordinates).toBe('38.4237, 27.1428')
    expect(izmir.answers.country ?? null).toBeNull()
    expect(izmir.answers.coordinates ?? null).toBeNull()
  })
})
