import { browser, expect, $ } from '@wdio/globals'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsConditionsOfExportPage from 'page-objects/add-ors-conditions-of-export.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddToAccreditationPage from 'page-objects/add-to-accreditation.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import ChangeRequestResponsePage from 'page-objects/change-request-response.page'
import ChangeRequestsPage from 'page-objects/change-requests.page'
import CmQueryPage from 'page-objects/cm-query.page'
import CmWorkItemPage from 'page-objects/cm-work-item.page'
import CmWorkItemsPage from 'page-objects/cm-work-items.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import UpdateOverseasSitePage from 'page-objects/update-overseas-site.page'

import { accreditationYear, caseManagementFrontendUrl } from '../../config.js'
import {
  WORK_ITEM_STATES,
  approveWorkItem,
  confirmApplicantContact,
  dulyMakeWorkItem,
  signInToCaseManagement
} from '../../helpers/case-management-journey.js'
import { assertDeclarationContent } from '../../helpers/declaration.js'
import { requireSeededOrganisation } from '../../helpers/integration-organisation/index.js'
import {
  addSiteToChangeRequest,
  currentYear,
  findRegistration,
  grantAccreditation,
  inYearRequestsUrl,
  manageUrl,
  openAccreditation,
  updateSiteUrl
} from '../../helpers/integration-organisation/in-year-changes.js'
import { openRegisterEnrolPage } from '../../helpers/integration-organisation/register-enrol-sign-in.js'
import { IN_YEAR_CHANGES_MATERIAL } from '../../helpers/integration-organisation/seeded-organisation.js'
import { reportDetails, reportStep } from '../../helpers/report-step.js'
import { waitForUrl } from '../../helpers/wait-for-url.js'

// In-year changes, end to end on the test environment.
//
//   Prerequisites  the organisation seeded for the run (onPrepare, see
//                  integration-organisation/hooks.js): approved in Re-Ex to
//                  reprocess and export every material, accredited in Re-Ex
//                  for this year, its steel exporter registration with 8
//                  accredited and 14 registered overseas sites
//                  (seeded-organisation.js). onComplete deletes it, pass or
//                  fail, unless KEEP_SEEDED_ORGANISATIONS=true.
//   Test 1         the steel reprocessor's accreditation: applied for,
//                  submitted and granted in case management
//   Test 2         the same for the steel exporter, which keeps its 8
//                  accredited sites, adds an interim site to each, and leaves
//                  the 14 registered ones registered
//   Prerequisite   the exporter's Manage overseas reprocessing sites page:
//                  each accredited site Approved with its interim site, each
//                  registered one Registered with none. The in-year tests
//                  (Test 4 on) start from this, and skip without it.
//   Test 3        the manage pages (/manage/{orgId}/{registrationNumber}/
//                  {Material}) open for both registrations
//   Test 4         operator: adds a registered overseas site to the
//                  exporter's accreditation in-year (RA-492), fills in what it
//                  is missing and submits the request
//   Test 5         case management: lists it as an in-year change application
//   Test 6         case management: duly makes, approves and grants it
//   Test 7         operator: the change request reads GRANTED and the site is
//                  accredited
//   Test 8         RA-682 AC01/AC02: operator changes an approved site's (A's)
//                  name and contact from its Change link, its locked fields
//                  (coordinates, recycling operations, Basel codes,
//                  conditions of export, BES evidence) with no Change link and
//                  country and coordinates read-only, and saves it
//   Test 9         RA-682 AC04: operator changes the interim site of another
//                  approved site (B) and saves it
//   Test 10        RA-682 AC05/AC06: the request of A and B is free: the
//                  declaration, then straight to the confirmation, no payment
//   Test 11        RA-682 AC03: A and B are pending, with no Change link,
//                  while another approved site still has one
//   Test 12        RA-698 AC11/AC12: operator adds another registered site,
//                  Q, in a request of its own; case management duly makes it
//                  and queries it with one combined "ORS and BES evidence"
//                  scope (only an add-ORS application can be queried), and it
//                  becomes Queried
//   Test 13        RA-698 AC01/AC02: operator sees Q's item Queried in the
//                  change requests, with the query note, through its View link
//   Test 14        RA-698 AC03/AC04/AC05/AC07/AC09/AC12: operator answers it:
//                  Change links on the open fields only, country and
//                  coordinates greyed out, no Manage or Add ORS while the
//                  query is open, blank answers refused; changes the name and
//                  uploads new BES evidence
//   Test 15        RA-698 AC06/AC08/AC10: the declaration resends it, the
//                  item reads Updated with nothing left to change, and case
//                  management shows the work item Updated with the answer
//   Test 16        ORS update submission AC1/AC3: A and B's update arrives in
//                  case management as two applications, each with its own
//                  IYC-ORS-yyyy-nnnnn reference (the operator's), both with
//                  one SUB- submission reference, and neither listed twice
//   Test 17        AC4: A's card: submitted on, submission reference and
//                  count, reference linking to it, organisation name, ID and
//                  material, site and ORS ID, request type, Unassigned and
//                  Not started (AC2's rejected submission and AC3's resend
//                  can't be caused from the frontend)
//   Test 18        Related change requests AC1: case management names the
//                  tab "Related change requests (2)" on each of the ORS
//                  update's (A and B's) tabs
//   Test 19        AC1/AC2: A's tab: the Accreditation section, then A and B,
//                  A first, each linked, "-" for no fee, on one page
//   Test 20        AC3: B's reference opens B, whose tab lists B first
//   Test 21        AC4: Q, submitted on its own, lists only itself
//   Test 22        operator: one submission of more than 10 requests, the
//                  interim site of every approved site still changeable
//                  renamed and every registered site left that needs no BES
//                  evidence added
//   Test 23        AC2: its Related change requests: 10 to a page, this
//                  request first on page 1, every request once across the
//                  pages (AC5's registration-only request needs data the run
//                  does not make)
//
// The accreditations are ACCREDITATION_YEAR's (next year by default), as
// accreditation-workflow's are: an application is built from the year
// before's Re-Ex accreditation, and Re-Ex only holds this year's. The in-year
// pages work on any granted exporter accreditation. On test the /manage pages
// show the latest accreditation granted, so Test 3 and the prerequisite read
// the ACCREDITATION_YEAR one there. The in-year pages are entered from the
// accreditation's landing page (Test 4), and Test 7 still skips until the
// accreditations' year comes.
//
// Tests 5 to 7 need the backend to send a submitted change request to case
// management (AccreditationChanges__SubmitToCaseManagement on
// epr-register-enrol-backend). Until it does on test, case management lists
// no in-year change for the organisation, and they skip, saying so.
//
// The tests share the organisation and run in order: each skips, saying why,
// when the one it builds on did not get as far as it needs.

const MATERIAL = IN_YEAR_CHANGES_MATERIAL
const YEAR = Number(accreditationYear)

const IN_YEAR_CHANGE_REFERENCE = /^IYC-ORS-\d{4}-\d{5}$/
// e.g. A27EX0626712752ST: the year, the registration type, a number and the
// material.
const ACCREDITATION_NUMBER = /A\d{2}[A-Z]{2}\d+[A-Z]{2}/
const APPROVAL_NOTE = 'In-year changes integration test: the site is suitable.'

// Case management lists a submission once it has processed it, and pushes a
// decision back to the operator backend shortly after recording it.
const CASE_MANAGEMENT_TIMEOUT = 90 * 1000
const PUSH_TIMEOUT = 2 * 60 * 1000

const mainText = async () =>
  (await $('main').getText()).replace(/\s+/g, ' ').slice(0, 500)

describe('In-year changes: an overseas site added to a granted accreditation - test environment', function () {
  let organisation
  const progress = {}
  const managesYear = YEAR === currentYear()

  function requireStage(context, stage, reason = `not ${stage}`) {
    if (!progress[stage]) {
      reportDetails('Skipped', { reason })
      context.skip()
    }
  }

  // A charged request's page after the declaration: /payment, or since the
  // frontend took the operator straight on to pay, /pay?request=...
  async function waitForPayment({ timeout = 60000 } = {}) {
    await waitForUrl(
      (url) => /\/pay(ment)?$/.test(new URL(url).pathname),
      'Did not reach the payment page',
      { timeout }
    )
  }

  async function waitForPath(suffix, { timeout = 30000 } = {}) {
    await waitForUrl(
      (url) => new URL(url).pathname.endsWith(suffix),
      `Did not reach ${suffix}`,
      { timeout }
    )
  }

  async function openManagePage(registration, path = '') {
    await openRegisterEnrolPage(
      `${manageUrl(organisation, registration)}${path}`,
      organisation.email
    )
  }

  async function openWorkItem() {
    await browser.url(
      `${caseManagementFrontendUrl}/work-items/${progress.workItem.workItemId}`
    )
    await CmWorkItemPage.waitUntilLoaded()
  }

  // ── Prerequisites ─────────────────────────────────────────────────────────
  before(function () {
    if (process.env.ENVIRONMENT !== 'test') {
      this.skip()
    }
    // Fails, saying why, should seeding have failed.
    organisation = requireSeededOrganisation()
    progress.reprocessor = findRegistration(
      organisation,
      'reprocessor',
      MATERIAL
    )
    progress.exporter = findRegistration(organisation, 'exporter', MATERIAL)
    reportDetails('Organisation', {
      orgId: organisation.orgId,
      id: organisation.id,
      name: organisation.name,
      defraIdEmail: organisation.email,
      year: YEAR,
      reprocessor: progress.reprocessor.registrationNumber,
      exporter: progress.exporter.registrationNumber,
      exporterOverseasSites: Object.keys(progress.exporter.overseasSites ?? {}),
      reprocessorManageUrl: manageUrl(organisation, progress.reprocessor),
      exporterManageUrl: manageUrl(organisation, progress.exporter)
    })
  })

  it(`Test 1: the ${MATERIAL} reprocessor's ${YEAR} accreditation is submitted and granted`, async () => {
    progress.reprocessorGrant = await grantAccreditation(
      organisation,
      progress.reprocessor,
      { year: YEAR }
    )
    reportDetails('Granted', progress.reprocessorGrant)
  })

  it(`Test 2: the ${MATERIAL} exporter's ${YEAR} accreditation is submitted and granted, its registered sites left registered`, async () => {
    progress.exporterGrant = await grantAccreditation(
      organisation,
      progress.exporter,
      { year: YEAR }
    )
    reportDetails('Granted', progress.exporterGrant)
  })

  it(`Prerequisite: the ${MATERIAL} exporter has accredited sites with interim sites and registered sites`, async function () {
    requireStage(
      this,
      'exporterGrant',
      "the exporter's accreditation was not granted"
    )
    const { accreditedSiteIds, registeredSiteIds, interimSites } =
      progress.exporterGrant

    const interimSiteIdsOf = (siteId) =>
      interimSites
        .filter(({ orsId }) => orsId === siteId)
        .map(({ interimSiteId }) => interimSiteId)
    const expected = new Map([
      ...accreditedSiteIds.map((id) => [id, 'Approved']),
      ...registeredSiteIds.map((id) => [id, 'Registered'])
    ])

    await reportStep('Operator: open Manage overseas reprocessing sites', () =>
      openManagePage(progress.exporter, '/overseas-sites')
    )

    // Ten sites to a page, and the exporter has more: each page's sites are
    // checked, then the next page's, until there is none.
    const checked = []
    for (let page = 1; ; page++) {
      await ManageOverseasSitesPage.table.waitForDisplayed({ timeout: 30000 })
      await reportStep(`Sites on page ${page}`, async () => {
        for (const siteId of await ManageOverseasSitesPage.rowOrsIds()) {
          const status = expected.get(siteId)
          if (!status) {
            continue
          }
          await expect(ManageOverseasSitesPage.orsStatusTag(siteId)).toHaveText(
            status
          )
          if (status === 'Approved') {
            // Each accredited site, with the interim site added for it.
            expect(interimSiteIdsOf(siteId)).not.toHaveLength(0)
            expect(
              await ManageOverseasSitesPage.interimSiteIdsIn(siteId)
            ).toEqual(interimSiteIdsOf(siteId))
          } else {
            await expect(
              ManageOverseasSitesPage.interimSiteDisclosure(siteId)
            ).not.toBeExisting()
          }
          checked.push(siteId)
        }
      })
      const next = ManageOverseasSitesPage.pagination.$(
        '.govuk-pagination__next a'
      )
      if (!(await next.isExisting())) {
        break
      }
      await ManageOverseasSitesPage.clickAndWaitForNextPage(next)
    }
    expect([...checked].sort()).toEqual([...expected.keys()].sort())

    progress.sitesReady = true
    reportDetails('Overseas sites', {
      accredited: accreditedSiteIds,
      registered: registeredSiteIds,
      interimSites
    })
  })

  it('Test 3: the manage pages open for both registrations', async () => {
    for (const type of ['reprocessor', 'exporter']) {
      const registration = progress[type]
      await reportStep(`Operator: open the ${type}'s manage page`, async () => {
        await openManagePage(registration)
        await ManageRegistrationAccreditationPage.registrationNumber.waitForDisplayed(
          { timeout: 30000 }
        )
        await expect(
          ManageRegistrationAccreditationPage.registrationNumber
        ).toHaveText(expect.stringContaining(registration.registrationNumber))
        // The page shows the latest accreditation granted here, the
        // ACCREDITATION_YEAR one once Test 1 or 2 has granted it, and the
        // registration alone before that.
        if (progress[`${type}Grant`]) {
          await expect(
            ManageRegistrationAccreditationPage.accreditationNumber
          ).toBeDisplayed()
          // For case management's Related change requests tab.
          progress[`${type}AccreditationNumber`] = (
            await ManageRegistrationAccreditationPage.accreditationNumber.getText()
          ).match(ACCREDITATION_NUMBER)?.[0]
        } else {
          await expect(
            ManageRegistrationAccreditationPage.registrationStatusTag
          ).toHaveText(expect.stringMatching(/granted|approved/i))
        }
        // Only an exporter manages overseas sites.
        const sitesLink = expect(
          ManageRegistrationAccreditationPage.manageOverseasSitesLink
        )
        await (type === 'exporter'
          ? sitesLink.toBeDisplayed()
          : sitesLink.not.toBeExisting())
        reportDetails(`${type} manage page`, {
          url: await browser.getUrl(),
          text: await mainText()
        })
      })
    }
  })

  // On a registered site's /add page: fills in the recycling operation and
  // conditions of export a site Re-Ex registered is missing, and puts it on
  // the request, back on /requests.
  async function completeAddedSite(siteId) {
    if (
      await AddToAccreditationPage.rowMissingTag(
        'recycling-operation'
      ).isExisting()
    ) {
      await AddToAccreditationPage.openRowAction('recycling-operation')
      await waitForPath(`/add/${siteId}/recycling-operation`)
      await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
      await AddOrsRecyclingOperationPage.continue()
      await waitForPath(`/add/${siteId}`)
    }
    if (
      await AddToAccreditationPage.rowMissingTag(
        'conditions-of-export'
      ).isExisting()
    ) {
      await AddToAccreditationPage.openRowAction('conditions-of-export')
      await waitForPath(`/add/${siteId}/conditions-of-export`)
      await AddOrsConditionsOfExportPage.selectNo()
      await AddOrsConditionsOfExportPage.continue()
      await waitForPath(`/add/${siteId}`)
    }
    for (const row of ['recycling-operation', 'conditions-of-export']) {
      await expect(AddToAccreditationPage.rowMissingTag(row)).not.toBeExisting()
    }
    await AddToAccreditationPage.continue()
    await waitForPath('/requests')
  }

  // Adds the first of candidateIds that needs no BES evidence to the
  // exporter's accreditation in-year, fills in what it is missing and
  // submits the request, which has a charge. Returns the site.
  async function addRegisteredSiteAndSubmit(candidateIds) {
    const { applicationId } = progress.exporterGrant
    const registeredSiteIds = candidateIds
    await reportStep(`Operator: enter the ${YEAR} accreditation`, async () => {
      const status = await openAccreditation(
        organisation,
        progress.exporter,
        YEAR
      )
      expect(status).toContain('GRANTED')
    })

    // The first registered site that needs no BES evidence (one in the EU or
    // OECD): any other is taken off the request again.
    const site = await reportStep(
      'Operator: add a registered site to the accreditation',
      async () => {
        for (const siteId of registeredSiteIds) {
          await addSiteToChangeRequest(applicationId, siteId)
          await waitForPath(`/add/${siteId}`)
          if (
            await AddToAccreditationPage.rowMissingTag(
              'bes-evidence'
            ).isExisting()
          ) {
            await AddToAccreditationPage.clickAndWaitForNextPage(
              AddToAccreditationPage.cancelLink
            )
            continue
          }
          return {
            siteId,
            heading: (await AddToAccreditationPage.pageHeading.getText()).trim()
          }
        }
        throw new Error(
          `Every registered site (${registeredSiteIds}) needs BES evidence`
        )
      }
    )
    reportDetails('Site', site)

    // A site Re-Ex registered has a location but no recycling operation or
    // conditions of export.
    await reportStep(
      `Operator: fill in site ${site.siteId}'s missing information`,
      async () => {
        await completeAddedSite(site.siteId)
        await expect(
          AccreditationRequestsPage.requestRows
        ).toBeElementsArrayOfSize(1)
      }
    )

    await reportStep('Operator: submit the request', async () => {
      await AccreditationRequestsPage.continue()
      await waitForPath('/declaration')
      await SubmitApplicationPage.submitApplication()
      // Only reached once the request is submitted: a submission case
      // management refuses reopens the request and shows an error instead.
      await waitForPayment()
      reportDetails('Submitted', {
        url: await browser.getUrl(),
        text: await mainText()
      })
    })
    return site
  }

  it('Test 4: operator adds a registered overseas site to the accreditation in-year and submits the request', async function () {
    requireStage(
      this,
      'sitesReady',
      "the exporter's overseas sites are not ready (see the prerequisite)"
    )
    const site = await addRegisteredSiteAndSubmit(
      progress.exporterGrant.registeredSiteIds
    )
    progress.site = site
    progress.submitted = true
  })

  it('Test 5: case management lists the request as an in-year change application', async function () {
    requireStage(this, 'submitted')
    await signInToCaseManagement()

    let listed = []
    const found = await reportStep(
      'Case management: filter by organisation and In-year change',
      () =>
        browser
          .waitUntil(
            async () => {
              await CmWorkItemsPage.open()
              await CmWorkItemsPage.filterApplications(organisation.name, {
                applicationType: 'in-year-change'
              })
              listed = await CmWorkItemsPage.workItems()
              return listed.length > 0
            },
            { timeout: CASE_MANAGEMENT_TIMEOUT, interval: 10000 }
          )
          .then(
            () => true,
            () => false
          )
    )
    reportDetails('Listed', listed)
    if (!found) {
      reportDetails('Skipped', {
        reason:
          `Case management lists no in-year change for ${organisation.name} ` +
          `${CASE_MANAGEMENT_TIMEOUT / 1000}s after it was submitted: ` +
          'AccreditationChanges__SubmitToCaseManagement is off for ' +
          'epr-register-enrol-backend on this environment.'
      })
      this.skip()
    }

    expect(listed).toHaveLength(1)
    const [workItem] = listed
    expect(workItem).toEqual(
      expect.objectContaining({
        reference: expect.stringMatching(IN_YEAR_CHANGE_REFERENCE),
        state: WORK_ITEM_STATES.notStarted,
        requestType: 'Request type: Add registered ORS to accreditation'
      })
    )
    progress.workItem = workItem

    await reportStep(
      `Case management: open ${workItem.reference}`,
      async () => {
        await CmWorkItemsPage.openWorkItem(workItem.workItemId)
        await waitForPath(`/work-items/${workItem.workItemId}`)
        await CmWorkItemPage.waitUntilLoaded()
        await expect(CmWorkItemPage.reference).toHaveText(workItem.reference)
      }
    )
    reportDetails('Work item', {
      ...workItem,
      url: `${caseManagementFrontendUrl}/work-items/${workItem.workItemId}`
    })
    progress.listed = true
  })

  it('Test 6: case management duly makes, approves and grants the in-year change', async function () {
    requireStage(this, 'listed')

    await reportStep('Case management: duly make', async () => {
      await openWorkItem()
      await dulyMakeWorkItem({ paymentDate: new Date() })
      await expect(CmWorkItemPage.stateTag).toHaveText(
        WORK_ITEM_STATES.dulyMade
      )
    })

    await reportStep('Case management: approve', async () => {
      await openWorkItem()
      // An in-year change applies from a date in the accreditation's year:
      // case management refuses one before 1 January of it.
      const today = new Date().toISOString().slice(0, 10)
      const startOfYear = `${YEAR}-01-01`
      await approveWorkItem({
        note: APPROVAL_NOTE,
        effectiveDate: today > startOfYear ? today : startOfYear
      })
      await expect(CmWorkItemPage.stateTag).toHaveText(
        WORK_ITEM_STATES.approved
      )
      await expect(CmWorkItemPage.pendingContactBanner).toBeDisplayed()
    })

    await reportStep('Case management: confirm contact (grant)', async () => {
      await openWorkItem()
      await confirmApplicantContact()
      await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.granted)
      await expect(CmWorkItemPage.outcomePanel).toBeDisplayed()
    })
    progress.granted = true
  })

  it('Test 7: operator sees the change request GRANTED and the site accredited', async function () {
    requireStage(this, 'granted')
    if (!managesYear) {
      reportDetails('Skipped', {
        reason: `The manage pages show ${currentYear()}'s accreditation, not ${YEAR}'s, so the change request is not on them yet.`
      })
      this.skip()
    }

    await reportStep('Operator: the change request reads GRANTED', () =>
      browser.waitUntil(
        async () => {
          await openManagePage(progress.exporter, '/change-requests')
          await ChangeRequestsPage.table.waitForDisplayed({ timeout: 30000 })
          const [itemId] = await ChangeRequestsPage.rowItemIds()
          await ChangeRequestsPage.clickReliably(
            ChangeRequestsPage.viewLink(itemId)
          )
          await waitForPath(`/change-requests/${itemId}`)
          return /granted/i.test(
            await ChangeRequestDetailPage.statusTag.getText()
          )
        },
        {
          timeout: PUSH_TIMEOUT,
          interval: 10000,
          timeoutMsg: `${progress.workItem.reference} did not read GRANTED for the operator`
        }
      )
    )

    await reportStep(
      `Operator: site ${progress.site.siteId} is accredited`,
      async () => {
        await openManagePage(progress.exporter, '/overseas-sites')
        await ManageOverseasSitesPage.openTab('accredited')
        await expect(
          ManageOverseasSitesPage.siteRow('accredited', progress.site.siteId)
        ).toBeExisting()
      }
    )
  })

  // ── RA-682: change approved overseas sites' details in-year ────────────────
  // On two of the exporter's approved sites, A and B, each with the interim
  // site the prerequisite checked. They are approved, not registered, so they
  // are not the site Test 4 added, and a change to them is a request of its
  // own, after Tests 5 to 7 have counted Test 4's.

  async function openSiteDetails(siteId) {
    await openManagePage(progress.exporter, '/overseas-sites')
    await ManageOverseasSitesPage.table.waitForDisplayed({ timeout: 30000 })
    await ManageOverseasSitesPage.changeSite(siteId)
    await waitForPath(`/update/${siteId}`)
  }

  it("Test 8: operator changes an approved site's name and contact, its locked fields locked (RA-682 AC01, AC02)", async function () {
    requireStage(
      this,
      'sitesReady',
      "the exporter's overseas sites are not ready (see the prerequisite)"
    )
    const { accreditedSiteIds, interimSites } = progress.exporterGrant

    // A and B: the first two approved sites with a Change link on the first
    // page of Manage overseas reprocessing sites (AC01: a means to change).
    const [a, b] = await reportStep(
      'Operator: approved sites with a Change link',
      async () => {
        await openManagePage(progress.exporter, '/overseas-sites')
        await ManageOverseasSitesPage.table.waitForDisplayed({ timeout: 30000 })
        const changeable = []
        for (const siteId of accreditedSiteIds) {
          if (
            await ManageOverseasSitesPage.changeSiteLink(siteId).isExisting()
          ) {
            changeable.push(siteId)
          }
        }
        expect(changeable.length).toBeGreaterThanOrEqual(3)
        return changeable
      }
    )
    const interimOf = (siteId) =>
      interimSites.find(({ orsId }) => orsId === siteId)
    progress.update = {
      a,
      b,
      bInterim: interimOf(b),
      siteName: `Steel ORS ${a} renamed in-year`,
      contactName: 'Ines Martens',
      contactEmail: `ors${a}.in-year@example.com`,
      interimName: `In-year interim site for ORS ${b}, renamed`
    }
    const update = progress.update
    reportDetails('Sites', { a, b, bInterim: update.bInterim })

    await reportStep(`Operator: open site ${a}'s details`, async () => {
      await openSiteDetails(a)
      await expect(UpdateOverseasSitePage.statusTag).toHaveText('Approved')
    })

    await reportStep(
      'AC02: coordinates, recycling operations, Basel codes, conditions of export and BES evidence have no Change link',
      async () => {
        for (const locked of [
          'coordinates',
          'recycling-operation',
          'basel-codes',
          // Steel: conditions of export applies to steel and aluminium.
          'conditions-of-export',
          'bes-evidence'
        ]) {
          await expect(UpdateOverseasSitePage.rowValue(locked)).toExist()
          await expect(UpdateOverseasSitePage.rowAction(locked)).not.toExist()
        }
        for (const changeable of ['site-name', 'location', 'contact-name']) {
          await expect(UpdateOverseasSitePage.rowAction(changeable)).toExist()
        }
      }
    )

    await reportStep(
      'AC02: on the location step, country and coordinates are read-only',
      async () => {
        await UpdateOverseasSitePage.openRowAction('location')
        await waitForPath(`/update/${a}/details/location`)
        for (const field of ['country', 'coordinates']) {
          await expect(UpdateOverseasSitePage.input(field)).toHaveAttribute(
            'readonly'
          )
          await expect(UpdateOverseasSitePage.input(field)).not.toHaveValue('')
        }
        await expect(
          UpdateOverseasSitePage.input('townOrCity')
        ).not.toHaveAttribute('readonly')
        // Saved unchanged: the read-only values are shown but not sent.
        await UpdateOverseasSitePage.continue()
        await waitForPath(`/update/${a}`)
      }
    )

    await reportStep(
      'AC01: change the name and contact, and review them',
      async () => {
        await UpdateOverseasSitePage.openRowAction('site-name')
        await UpdateOverseasSitePage.fill({ siteName: update.siteName })
        await UpdateOverseasSitePage.continue()
        await waitForPath(`/update/${a}`)
        await expect(UpdateOverseasSitePage.successBanner).toHaveText(
          expect.stringContaining('Site name updated.')
        )

        await UpdateOverseasSitePage.openRowAction('contact-email')
        await UpdateOverseasSitePage.fill({
          contactName: update.contactName,
          contactEmail: update.contactEmail
        })
        await UpdateOverseasSitePage.continue()
        await waitForPath(`/update/${a}`)

        await expect(UpdateOverseasSitePage.statusTag).toHaveText('In progress')
        await expect(UpdateOverseasSitePage.rowValue('site-name')).toHaveText(
          update.siteName
        )
        await expect(
          UpdateOverseasSitePage.rowValue('contact-name')
        ).toHaveText(update.contactName)
        await expect(
          UpdateOverseasSitePage.rowValue('contact-email')
        ).toHaveText(update.contactEmail)
      }
    )

    await reportStep('AC01: save the change', async () => {
      await UpdateOverseasSitePage.saveAndContinue()
      await waitForPath('/requests')
      await expect(
        AccreditationRequestsPage.requestRows
      ).toBeElementsArrayOfSize(1)
      await expect(AccreditationRequestsPage.requestType(a)).toHaveText(
        'ORS update'
      )
    })
    progress.changedA = true
  })

  it("Test 9: operator changes another approved site's interim site (RA-682 AC04)", async function () {
    requireStage(this, 'changedA', "site A's change was not saved")
    const { b, bInterim, interimName } = progress.update
    if (!bInterim) {
      throw new Error(`Site ${b} has no interim site from the prerequisite`)
    }
    const key = `interim-${bInterim.interimSiteId}`

    await reportStep(`Operator: change site ${b}'s interim site`, async () => {
      await openSiteDetails(b)
      await expect(UpdateOverseasSitePage.statusTag).toHaveText('Approved')
      await UpdateOverseasSitePage.changeInterim(key)
      await waitForPath(`/update/${b}/interim-sites/${bInterim.interimSiteId}`)
      // As on the site itself, country and recycling operations are locked.
      for (const field of ['country', 'operation-codes']) {
        await expect(UpdateOverseasSitePage.input(field)).toHaveAttribute(
          'readonly'
        )
      }
      await UpdateOverseasSitePage.fill({ siteName: interimName })
      await UpdateOverseasSitePage.continue()
      await waitForPath(`/update/${b}`)
    })

    await reportStep('Review the interim site change', async () => {
      await expect(UpdateOverseasSitePage.interimState(key)).toHaveText(
        'Changed'
      )
      await expect(UpdateOverseasSitePage.interimLine(key)).toHaveText(
        expect.stringContaining(interimName)
      )
      await expect(UpdateOverseasSitePage.statusTag).toHaveText('In progress')
    })

    await reportStep('Save the change', async () => {
      await UpdateOverseasSitePage.saveAndContinue()
      await waitForPath('/requests')
      await expect(
        AccreditationRequestsPage.requestRows
      ).toBeElementsArrayOfSize(2)
      await expect(AccreditationRequestsPage.requestType(b)).toHaveText(
        'ORS update'
      )
    })
    progress.changedB = true
  })

  it('Test 10: the changes are free: declaration, then the confirmation with no payment (RA-682 AC05, AC06)', async function () {
    requireStage(this, 'changedB', "site B's interim site change was not saved")

    await reportStep('AC05: the request has no charge', async () => {
      await expect(AccreditationRequestsPage.chargeInset).not.toExist()
      await expect(AccreditationRequestsPage.chargeCount).not.toExist()
    })

    await reportStep('AC06: the existing declaration page', async () => {
      await AccreditationRequestsPage.continue()
      await waitForPath('/declaration')
      await assertDeclarationContent(SubmitApplicationPage)
    })

    await reportStep('AC06: submit to the regulator', async () => {
      await SubmitApplicationPage.submitApplication()
      // Straight to the confirmation: a request with a charge goes to
      // /payment instead.
      await waitForPath('/submitted', { timeout: 60000 })
      await expect(UpdateOverseasSitePage.submittedPanel).toHaveText(
        expect.stringContaining('In year change application submitted')
      )
      await expect(
        UpdateOverseasSitePage.submittedReferences
      ).toBeElementsArrayOfSize(2)
      progress.update.references = []
      for (const reference of await UpdateOverseasSitePage.submittedReferences) {
        await expect(reference).toHaveText(IN_YEAR_CHANGE_REFERENCE)
        progress.update.references.push((await reference.getText()).trim())
      }
      await expect(UpdateOverseasSitePage.submittedNext).toHaveText(
        expect.stringContaining('There is no charge')
      )
      reportDetails('Submitted', {
        url: await browser.getUrl(),
        text: await mainText()
      })
    })
    progress.updateSubmitted = true
  })

  it('Test 11: the changed sites are pending, with no Change link (RA-682 AC03)', async function () {
    requireStage(this, 'updateSubmitted', 'the site changes were not submitted')
    const { a, b } = progress.update
    const others = progress.exporterGrant.accreditedSiteIds.filter(
      (siteId) => ![a, b].includes(siteId)
    )

    await reportStep(
      'Manage overseas reprocessing sites: no Change link on A or B',
      async () => {
        await openManagePage(progress.exporter, '/overseas-sites')
        await ManageOverseasSitesPage.table.waitForDisplayed({ timeout: 30000 })
        for (const siteId of [a, b]) {
          await expect(
            ManageOverseasSitesPage.changeSiteLink(siteId)
          ).not.toExist()
        }
        // Only the pending sites lose it.
        let otherChangeable = false
        for (const siteId of others) {
          otherChangeable ||=
            await ManageOverseasSitesPage.changeSiteLink(siteId).isExisting()
        }
        expect(otherChangeable).toBe(true)
      }
    )

    const { applicationId } = progress.exporterGrant
    await reportStep(
      `Site ${a}'s details: pending, nothing to change`,
      async () => {
        await browser.url(updateSiteUrl(applicationId, a))
        await waitForPath(`/update/${a}`)
        await expect(UpdateOverseasSitePage.statusTag).toHaveText('Pending')
        await expect(UpdateOverseasSitePage.pendingInset).toBeDisplayed()
        for (const row of ['site-name', 'location', 'contact-name']) {
          await expect(UpdateOverseasSitePage.rowAction(row)).not.toExist()
        }
      }
    )

    await reportStep(
      `Site ${b}'s details: its interim site can't be changed`,
      async () => {
        await browser.url(updateSiteUrl(applicationId, b))
        await waitForPath(`/update/${b}`)
        await expect(UpdateOverseasSitePage.statusTag).toHaveText('Pending')
        await expect(
          $(
            `[data-testid="interim-${progress.update.bInterim.interimSiteId}-change"]`
          )
        ).not.toExist()
        await expect($('[data-testid="add-interim-site"]')).not.toExist()
      }
    )
  })

  // ── RA-698: a regulator's query on an in-year ORS change, answered ─────────
  // Case management offers a query on an "Add registered ORS" application (an
  // "Update approved ORS" one has only Make Determination), so the operator
  // first adds another registered site, Q, in a request of its own. Case
  // management duly makes it and queries it, and the operator answers through
  // the change requests pages.

  const QUERY_NOTE =
    'In-year changes integration test: please confirm the site name and send current BES evidence.'

  async function openChangeRequests() {
    await openManagePage(progress.exporter, '/change-requests')
    await ChangeRequestsPage.table.waitForDisplayed({ timeout: 30000 })
  }

  // Q's item on the operator's change requests list, by its site's name.
  async function findItemOfQ() {
    const { siteId, heading } = progress.query.site
    for (const itemId of await ChangeRequestsPage.rowItemIds()) {
      const name = (await ChangeRequestsPage.siteName(itemId).getText()).trim()
      if (name && (name.includes(`(${siteId})`) || heading.includes(name))) {
        return itemId
      }
    }
    return undefined
  }

  const itemPagePath = (itemId) => `/change-requests/${itemId}`

  async function openItemOfQ() {
    await openManagePage(progress.exporter, itemPagePath(progress.query.itemId))
    await ChangeRequestDetailPage.pageHeading.waitForDisplayed({
      timeout: 30000
    })
  }

  it('Test 12: case management duly makes and queries an add-ORS application as one ORS and BES evidence query (RA-698 AC11, AC12)', async function () {
    requireStage(
      this,
      'sitesReady',
      "the exporter's overseas sites are not ready (see the prerequisite)"
    )
    const site = await addRegisteredSiteAndSubmit(
      progress.exporterGrant.registeredSiteIds.filter(
        (siteId) => siteId !== progress.site?.siteId
      )
    )
    progress.query = { site }

    await signInToCaseManagement()
    const workItem = await reportStep(
      `Case management: find site ${site.siteId}'s application`,
      async () => {
        let found
        await browser.waitUntil(
          async () => {
            await CmWorkItemsPage.open()
            await CmWorkItemsPage.filterApplications(organisation.name, {
              applicationType: 'in-year-change'
            })
            found = (await CmWorkItemsPage.workItems()).find(
              (item) =>
                item.site.endsWith(`(${site.siteId})`) &&
                /Add registered ORS/.test(item.requestType)
            )
            return Boolean(found)
          },
          {
            timeout: CASE_MANAGEMENT_TIMEOUT,
            interval: 10000,
            timeoutMsg: `Case management lists no application for site ${site.siteId}`
          }
        )
        return found
      }
    )
    progress.query.workItem = workItem
    const workItemUrl = `${caseManagementFrontendUrl}/work-items/${workItem.workItemId}`
    reportDetails('Work item', { ...workItem, url: workItemUrl })

    await reportStep(
      `Case management: duly make ${workItem.reference}`,
      async () => {
        await browser.url(workItemUrl)
        await CmWorkItemPage.waitUntilLoaded()
        await dulyMakeWorkItem({ paymentDate: new Date() })
        await expect(CmWorkItemPage.stateTag).toHaveText(
          WORK_ITEM_STATES.dulyMade
        )
      }
    )

    await reportStep(
      'AC12: the query is for the ORS and its BES evidence together',
      async () => {
        await CmWorkItemPage.startQuery()
        await waitForPath('/query')
        await expect(CmQueryPage.orsId).toHaveText(site.siteId)
        await expect(CmQueryPage.scope).toHaveText(
          'Overseas reprocessing site and BES evidence'
        )
        // No separate BES evidence section to tick.
        await expect(CmQueryPage.sectionCheckboxes).not.toBeExisting()
      }
    )

    await reportStep(
      'AC11: send the query: the work item is Queried',
      async () => {
        await CmQueryPage.sendQuery({ sections: [], reason: QUERY_NOTE })
        await CmWorkItemPage.waitUntilLoaded()
        await expect(CmWorkItemPage.stateTag).toHaveText(
          WORK_ITEM_STATES.queried
        )
      }
    )
    progress.queried = true
  })

  it('Test 13: operator sees the application Queried, and views its ORS (RA-698 AC01, AC02, AC11)', async function () {
    requireStage(
      this,
      'queried',
      'case management did not query the application'
    )

    // AC11: surfaced to the operator once case management pushes it.
    const itemId = await reportStep(
      'AC01: the change requests list shows the ORS Queried',
      async () => {
        let found
        await browser.waitUntil(
          async () => {
            await openChangeRequests()
            found = await findItemOfQ()
            return (
              found &&
              /queried/i.test(await ChangeRequestsPage.status(found).getText())
            )
          },
          {
            timeout: PUSH_TIMEOUT,
            interval: 10000,
            timeoutMsg: `Site ${progress.query.site.siteId}'s item did not read QUERIED for the operator`
          }
        )
        return found
      }
    )
    progress.query.itemId = itemId

    await reportStep('AC02: its View link opens the ORS summary', async () => {
      await ChangeRequestsPage.clickReliably(
        ChangeRequestsPage.viewLink(itemId)
      )
      await waitForPath(itemPagePath(itemId))
      await expect(ChangeRequestDetailPage.statusTag).toHaveText('QUERIED')
      await expect(ChangeRequestDetailPage.queryRaisedBanner).toHaveText(
        expect.stringContaining(
          'A query has been raised on this application for change.'
        )
      )
      await expect(ChangeRequestDetailPage.queryNote).toHaveText(QUERY_NOTE)
      reportDetails('Queried item', {
        url: await browser.getUrl(),
        text: await mainText()
      })
    })
    progress.queryShown = true
  })

  it('Test 14: operator answers the query: open fields only, no ORS management, blank answers refused (RA-698 AC03, AC04, AC05, AC07, AC09, AC12)', async function () {
    requireStage(this, 'queryShown', 'the operator was not shown the query')
    const { applicationId } = progress.exporterGrant
    const itemPath = itemPagePath(progress.query.itemId)

    await reportStep(
      'AC04: Change links on the open fields only, and Upload for BES evidence',
      async () => {
        await openItemOfQ()
        const open = await ChangeRequestDetailPage.rowIdsWithActions()
        reportDetails('Open fields', open)
        for (const field of ['site-name', 'location', 'contact-name']) {
          expect(open).toContain(field)
        }
        for (const locked of [
          'coordinates',
          'recycling-operation',
          'basel-codes',
          // Steel: conditions of export applies to steel and aluminium.
          'conditions-of-export'
        ]) {
          expect(open).not.toContain(locked)
        }
        // AC12: BES evidence is part of the same query, by upload only.
        await expect(
          ChangeRequestDetailPage.rowAction('bes-evidence')
        ).toHaveText(expect.stringContaining('Upload'))
      }
    )

    await reportStep(
      'AC04: on the location step, country and coordinates are greyed out',
      async () => {
        await ChangeRequestDetailPage.changeRow('location')
        await waitForPath(`${itemPath}/location`)
        await expect(ChangeRequestResponsePage.lockedCountry).toBeDisplayed()
        await expect(
          ChangeRequestResponsePage.lockedCoordinates
        ).toBeDisplayed()
        await expect(
          ChangeRequestResponsePage.addressLine1Input
        ).toBeDisplayed()
      }
    )

    await reportStep('AC07: a blank address line is refused', async () => {
      await ChangeRequestResponsePage.addressLine1Input.setValue('')
      await ChangeRequestResponsePage.continue()
      await expect(ChangeRequestResponsePage.errorSummary).toBeDisplayed()
      await waitForPath(`${itemPath}/location`)
    })

    await reportStep('AC07: a blank ORS name is refused', async () => {
      await openItemOfQ()
      await ChangeRequestDetailPage.changeRow('site-name')
      await waitForPath(`${itemPath}/site-name`)
      await AddOrsSiteNamePage.siteNameInput.setValue('')
      await AddOrsSiteNamePage.continue()
      await expect(AddOrsSiteNamePage.errorSummary).toBeDisplayed()
      await waitForPath(`${itemPath}/site-name`)
    })

    await reportStep(
      'AC05/AC09: no Manage or Add ORS while the query is open',
      async () => {
        await openManagePage(progress.exporter)
        await expect(
          ManageRegistrationAccreditationPage.manageOverseasSitesCard
        ).toBeDisplayed()
        await expect(
          ManageRegistrationAccreditationPage.manageOverseasSitesLink
        ).not.toBeExisting()
        // The in-year requests page, where sites are added, sends the
        // operator back to the manage page.
        await browser.url(inYearRequestsUrl(applicationId))
        await waitForUrl(
          (url) => new URL(url).pathname.startsWith('/manage/'),
          'The requests page did not send the operator back to the manage page'
        )
      }
    )

    progress.query.siteName = `Steel ORS ${progress.query.site.siteId} renamed in answer to the query`
    await reportStep('AC03: change the ORS name', async () => {
      await openItemOfQ()
      await ChangeRequestDetailPage.changeRow('site-name')
      await waitForPath(`${itemPath}/site-name`)
      await AddOrsSiteNamePage.enterSiteName(progress.query.siteName)
      await AddOrsSiteNamePage.continue()
      await waitForPath(itemPath)
      await expect(ChangeRequestDetailPage.rowValue('site-name')).toHaveText(
        progress.query.siteName
      )
    })

    await reportStep(
      'AC03/AC12: attach new BES evidence, the existing evidence read-only',
      async () => {
        await ChangeRequestDetailPage.changeRow('bes-evidence')
        await waitForPath(`${itemPath}/bes-evidence`)
        // Files held before the query have no Remove button.
        await expect(
          ChangeRequestResponsePage.removeButtons
        ).toBeElementsArrayOfSize(0)
        await ChangeRequestResponsePage.submitUpload('business-plan.pdf')
        await waitForPath(itemPath, { timeout: 120000 })
        await expect(
          ChangeRequestDetailPage.rowValue('bes-evidence')
        ).toHaveText(expect.stringContaining('business-plan'))
      }
    )
    progress.answered = true
  })

  it('Test 15: the answer is resent through the declaration, the item reads Updated, and case management has it (RA-698 AC06, AC08, AC10)', async function () {
    requireStage(this, 'answered', 'the query was not answered')
    const itemPath = itemPagePath(progress.query.itemId)

    await reportStep('AC06: the existing declaration page', async () => {
      await openItemOfQ()
      await ChangeRequestDetailPage.saveAndContinue()
      await waitForPath(`${itemPath}/declaration`)
      await assertDeclarationContent(SubmitApplicationPage)
    })

    await reportStep('AC06: resubmit: informed it was sent', async () => {
      await SubmitApplicationPage.submitApplication()
      await waitForUrl(
        (url) => !new URL(url).pathname.endsWith('/declaration'),
        'The declaration did not send the response',
        { timeout: 60000 }
      )
      await expect(
        ManageRegistrationAccreditationPage.successBanner
      ).toHaveText(expect.stringContaining('Request updated'))
      // AC09: nothing is queried now, so the link is back.
      await expect(
        ManageRegistrationAccreditationPage.manageOverseasSitesLink
      ).toBeDisplayed()
    })

    await reportStep(
      'AC08: the item reads Updated, with nothing to change',
      async () => {
        await openChangeRequests()
        await expect(
          ChangeRequestsPage.status(progress.query.itemId)
        ).toHaveText(expect.stringMatching(/updated/i))
        await openItemOfQ()
        await expect(ChangeRequestDetailPage.statusTag).toHaveText('UPDATED')
        await expect(
          ChangeRequestDetailPage.queryRaisedBanner
        ).not.toBeExisting()
        await expect(ChangeRequestDetailPage.rowValue('site-name')).toHaveText(
          progress.query.siteName
        )
        expect(await ChangeRequestDetailPage.rowIdsWithActions()).toEqual([])
        reportDetails('Updated item', {
          url: await browser.getUrl(),
          text: await mainText()
        })
      }
    )

    await reportStep(
      'AC10: case management has the answer, the work item Updated',
      async () => {
        await signInToCaseManagement()
        await browser.waitUntil(
          async () => {
            await browser.url(
              `${caseManagementFrontendUrl}/work-items/${progress.query.workItem.workItemId}`
            )
            await CmWorkItemPage.waitUntilLoaded()
            return (
              (await CmWorkItemPage.stateTag.getText()).trim() ===
              WORK_ITEM_STATES.updated
            )
          },
          {
            timeout: CASE_MANAGEMENT_TIMEOUT,
            interval: 10000,
            timeoutMsg: `${progress.query.workItem.reference} did not become ${WORK_ITEM_STATES.updated} in case management`
          }
        )
        await expect(CmWorkItemPage.summaryValue('site-name')).toHaveText(
          progress.query.siteName
        )
        reportDetails('Case management', {
          url: await browser.getUrl(),
          text: await mainText()
        })
      }
    )
  })

  // ── Related change requests ───────────────────────────────────────────────
  const workItemUrl = (workItemId, path = '') =>
    `${caseManagementFrontendUrl}/work-items/${workItemId}${path}`
  // The case tabs' pages: Application summary, Accreditation summary, Related
  // change requests and Application history.
  const CASE_TAB_PATHS = [
    '',
    '/accreditation-summary',
    '/related-requests',
    '/audit-log'
  ]
  const endsWithSite = (siteId) => expect.stringMatching(`\\(${siteId}\\)$`)
  const anyStatus = expect.stringMatching(/\S/)

  async function openRelatedRequests(workItemId) {
    await browser.url(workItemUrl(workItemId))
    await CmWorkItemPage.waitUntilLoaded()
    await CmWorkItemPage.clickReliably(CmWorkItemPage.relatedRequestsTab)
    await waitForPath(`/work-items/${workItemId}/related-requests`)
    const related = await CmWorkItemPage.relatedRequests()
    reportDetails('Related change requests', {
      url: await browser.getUrl(),
      related
    })
    return related
  }

  async function assertRelatedTabOnEveryTab(workItemId, count) {
    const names = []
    for (const path of CASE_TAB_PATHS) {
      await browser.url(workItemUrl(workItemId, path))
      await CmWorkItemPage.relatedRequestsTab.waitForDisplayed({
        timeout: 30000
      })
      names.push({
        page: path || '/',
        tab: (await CmWorkItemPage.relatedRequestsTab.getText()).trim()
      })
    }
    reportDetails('The tab, on each tab', names)
    expect(names.map(({ tab }) => tab)).toEqual(
      CASE_TAB_PATHS.map(() => `Related change requests (${count})`)
    )
  }

  // ── An ORS update in case management ──────────────────────────────────────
  it('Test 16: the ORS update of A and B arrives as two applications, each with its own reference, sharing one submission reference, and once only (ORS update submission AC1, AC3)', async function () {
    requireStage(
      this,
      'updateSubmitted',
      'the ORS update request was not submitted'
    )
    const { a, b, references } = progress.update

    await signInToCaseManagement()
    // Every in-year change of the organisation listed, once both have come.
    const listed = await reportStep(
      `Case management: find ${references.join(' and ')}`,
      async () => {
        let cards = []
        await browser.waitUntil(
          async () => {
            await CmWorkItemsPage.open()
            await CmWorkItemsPage.filterApplications(organisation.name, {
              applicationType: 'in-year-change'
            })
            cards = await CmWorkItemsPage.workItems()
            return references.every((reference) =>
              cards.some((card) => card.reference === reference)
            )
          },
          {
            timeout: CASE_MANAGEMENT_TIMEOUT,
            interval: 10000,
            timeoutMsg: `Case management does not list ${references.join(' and ')}`
          }
        )
        return cards
      }
    )
    reportDetails('Listed', listed)
    const updates = listed.filter(({ requestType }) =>
      /Update approved ORS/.test(requestType)
    )
    const ofSite = (siteId) => updates.find(({ orsId }) => orsId === siteId)
    const cards = { a: ofSite(a), b: ofSite(b) }

    await reportStep(
      'AC1: one Update approved ORS application per site, A and B',
      () => {
        expect(cards.a).toBeDefined()
        expect(cards.b).toBeDefined()
      }
    )
    progress.related = cards

    await reportStep(
      `AC1: each has its own reference, IYC-ORS-${YEAR}-nnnnn, the operator's`,
      () => {
        for (const card of [cards.a, cards.b]) {
          expect(card.reference).toMatch(new RegExp(`^IYC-ORS-${YEAR}-\\d{5}$`))
        }
        expect(cards.a.reference).not.toEqual(cards.b.reference)
        expect([cards.a.reference, cards.b.reference].sort()).toEqual(
          [...references].sort()
        )
      }
    )

    await reportStep(
      'AC1: both share one submission reference, SUB-yyyy-nnnn, of 2 applications',
      () => {
        expect(cards.a.submissionReference).toMatch(
          /^SUB-\d{4}-\d{4,} \(2 requests\)$/
        )
        expect(cards.b.submissionReference).toEqual(cards.a.submissionReference)
      }
    )

    await reportStep(
      'AC3: the submission is listed once: no second copy of either',
      () => {
        const submission = cards.a.submissionReference.split(' ')[0]
        expect(
          listed.filter(({ submissionReference }) =>
            submissionReference.startsWith(`${submission} `)
          )
        ).toHaveLength(2)
        for (const reference of references) {
          expect(
            listed.filter((card) => card.reference === reference)
          ).toHaveLength(1)
        }
        expect(updates).toHaveLength(2)
      }
    )
  })

  it("Test 17: an ORS update's card shows what a caseworker needs, starting Not started (ORS update submission AC4)", async function () {
    requireStage(this, 'related', "the update's applications were not found")
    const { a: card } = progress.related
    const today = new Date().toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Europe/London'
    })

    await reportStep(`AC4: ${card.reference}'s card`, () => {
      expect(card).toEqual(
        expect.objectContaining({
          submittedOn: today,
          submissionReference: expect.stringMatching(
            /^SUB-\d{4}-\d{4,} \(2 requests\)$/
          ),
          reference: expect.stringMatching(IN_YEAR_CHANGE_REFERENCE),
          href: `/work-items/${card.workItemId}`,
          organisationName: organisation.name,
          organisationId: `${organisation.orgId}`,
          material: 'Steel',
          siteName: expect.stringMatching(/\S/),
          orsId: progress.update.a,
          requestType: 'Request type: Update approved ORS',
          assignedTo: 'Unassigned',
          state: WORK_ITEM_STATES.notStarted
        })
      )
    })

    await reportStep(
      `AC4: the reference links to ${card.reference}`,
      async () => {
        await CmWorkItemsPage.openWorkItem(card.workItemId)
        await waitForPath(`/work-items/${card.workItemId}`)
        await CmWorkItemPage.waitUntilLoaded()
        await expect(CmWorkItemPage.headerTitle).toHaveText(
          `${card.siteName} (${card.orsId})`
        )
      }
    )
  })

  it('Test 18: case management names the ORS update tab "Related change requests (2)" on every tab (Related change requests AC1)', async function () {
    requireStage(this, 'related', "the update's applications were not found")

    await reportStep(
      'AC1: every tab shows the tab as "Related change requests (2)"',
      () => assertRelatedTabOnEveryTab(progress.related.a.workItemId, 2)
    )
  })

  it("Test 19: the ORS update's Related change requests: the accreditation, then both requests, this one first, on one page (Related change requests AC1, AC2)", async function () {
    requireStage(this, 'related', "the update's work items were not found")
    const { a, b } = progress.related

    const related = await reportStep(
      `Case management: open ${a.reference}'s Related change requests`,
      () => openRelatedRequests(a.workItemId)
    )

    await reportStep(
      'AC1: the Accreditation section: number, status, start date and year',
      async () => {
        await expect(
          CmWorkItemPage.relatedAccreditationValue('accreditation-number')
        ).toHaveText(
          progress.exporterAccreditationNumber ??
            expect.stringMatching(ACCREDITATION_NUMBER)
        )
        await expect(
          CmWorkItemPage.relatedAccreditationValue('status')
        ).toHaveText('Granted')
        await expect(
          CmWorkItemPage.relatedAccreditationValue('accreditation-start-date')
        ).toHaveText(`1 January ${YEAR}`)
        await expect(
          CmWorkItemPage.relatedAccreditationValue('accreditation-year')
        ).toHaveText(`${YEAR}`)
      }
    )

    await reportStep(
      'AC1: each request: reference linking to it, site and ORS ID, type, "-" for no fee, status; this one first',
      () => {
        expect(related).toEqual(
          [a, b].map((item) => ({
            reference: item.reference,
            href: `/work-items/${item.workItemId}`,
            site: endsWithSite(
              item === a ? progress.update.a : progress.update.b
            ),
            type: 'Update approved ORS',
            charge: '-',
            status: anyStatus
          }))
        )
      }
    )

    await reportStep('AC2: 10 requests or fewer: no pagination', async () => {
      await expect(CmWorkItemPage.relatedRequestsPagination).not.toBeExisting()
    })

    await reportStep(
      'AC1: the table heading reads "Related requests (2)"',
      async () => {
        await expect(CmWorkItemPage.relatedRequestsHeading).toHaveText(
          'Related requests (2)'
        )
      }
    )
  })

  it("Test 20: a related request's reference opens that request, listed first on its own tab (Related change requests AC3)", async function () {
    requireStage(this, 'related', "the update's work items were not found")
    const { a, b } = progress.related

    await reportStep(
      `Case management: open ${a.reference}'s Related change requests`,
      () => openRelatedRequests(a.workItemId)
    )

    await reportStep(
      `AC3: select ${b.reference}: its detail page opens`,
      async () => {
        await CmWorkItemPage.clickReliably(
          CmWorkItemPage.relatedRequestLink(b.reference)
        )
        await waitForPath(`/work-items/${b.workItemId}`)
        await CmWorkItemPage.waitUntilLoaded()
        await expect(CmWorkItemPage.headerTitle).toHaveText(
          endsWithSite(progress.update.b)
        )
      }
    )

    await reportStep(`AC1: ${b.reference}'s tab lists it first`, async () => {
      const related = await openRelatedRequests(b.workItemId)
      expect(related.map(({ reference }) => reference)).toEqual([
        b.reference,
        a.reference
      ])
    })
  })

  it('Test 21: a request submitted on its own lists only itself (Related change requests AC4)', async function () {
    requireStage(this, 'queried', "Q's application was not found")
    const { site, workItem } = progress.query

    await signInToCaseManagement()
    const related = await reportStep(
      `Case management: open ${workItem.reference}'s Related change requests`,
      () => openRelatedRequests(workItem.workItemId)
    )

    await reportStep('AC4: only this request, with its charge', () => {
      expect(related).toEqual([
        {
          reference: workItem.reference,
          href: `/work-items/${workItem.workItemId}`,
          site: endsWithSite(site.siteId),
          type: 'Add registered ORS to accreditation',
          charge: '£328.00',
          status: anyStatus
        }
      ])
    })

    await reportStep('AC4: no pagination', async () => {
      await expect(CmWorkItemPage.relatedRequestsPagination).not.toBeExisting()
    })

    await reportStep(
      'AC4: the heading reads "Related requests (1)"',
      async () => {
        await expect(CmWorkItemPage.relatedRequestsHeading).toHaveText(
          'Related requests (1)'
        )
      }
    )

    await reportStep(
      'AC4: every tab shows the tab as "Related change requests (1)"',
      () => assertRelatedTabOnEveryTab(workItem.workItemId, 1)
    )
  })

  // ── A submission of more than 10 requests ─────────────────────────────────
  it('Test 22: operator submits interim site changes and registered sites together, more than 10 requests (Related change requests AC2)', async function () {
    requireStage(
      this,
      'updateSubmitted',
      'the ORS update of A and B was not submitted'
    )
    const {
      applicationId,
      accreditedSiteIds,
      registeredSiteIds,
      interimSites
    } = progress.exporterGrant
    const interimOf = (siteId) =>
      interimSites.find(({ orsId }) => orsId === siteId)

    await reportStep(`Operator: enter the ${YEAR} accreditation`, async () => {
      expect(
        await openAccreditation(organisation, progress.exporter, YEAR)
      ).toContain('GRANTED')
    })

    // Every approved site still with a Change link (A and B are pending) and
    // an interim site: its interim site renamed.
    const changed = []
    for (const siteId of accreditedSiteIds) {
      const interim = interimOf(siteId)
      if (!interim) {
        continue
      }
      await openManagePage(progress.exporter, '/overseas-sites')
      await ManageOverseasSitesPage.table.waitForDisplayed({ timeout: 30000 })
      if (
        !(await ManageOverseasSitesPage.changeSiteLink(siteId).isExisting())
      ) {
        continue
      }
      await reportStep(
        `Operator: change site ${siteId}'s interim site`,
        async () => {
          const key = `interim-${interim.interimSiteId}`
          await ManageOverseasSitesPage.changeSite(siteId)
          await waitForPath(`/update/${siteId}`)
          await UpdateOverseasSitePage.changeInterim(key)
          await waitForPath(
            `/update/${siteId}/interim-sites/${interim.interimSiteId}`
          )
          await UpdateOverseasSitePage.fill({
            siteName: `In-year interim site for ORS ${siteId}, renamed in bulk`
          })
          await UpdateOverseasSitePage.continue()
          await waitForPath(`/update/${siteId}`)
          await expect(UpdateOverseasSitePage.interimState(key)).toHaveText(
            'Changed'
          )
          await UpdateOverseasSitePage.saveAndContinue()
          await waitForPath('/requests')
        }
      )
      changed.push(siteId)
    }

    // Every registered site not yet added that needs no BES evidence.
    const added = []
    const used = [progress.site?.siteId, progress.query?.site?.siteId]
    for (const siteId of registeredSiteIds.filter((id) => !used.includes(id))) {
      await reportStep(`Operator: add registered site ${siteId}`, async () => {
        await addSiteToChangeRequest(applicationId, siteId)
        await waitForPath(`/add/${siteId}`)
        if (
          await AddToAccreditationPage.rowMissingTag(
            'bes-evidence'
          ).isExisting()
        ) {
          await AddToAccreditationPage.clickAndWaitForNextPage(
            AddToAccreditationPage.cancelLink
          )
          return
        }
        await completeAddedSite(siteId)
        added.push(siteId)
      })
    }

    const total = changed.length + added.length
    progress.bulk = { changed, added, total }
    reportDetails('The request', progress.bulk)
    expect(total).toBeGreaterThan(10)

    await reportStep(`Operator: submit the ${total} requests`, async () => {
      await AccreditationRequestsPage.continue()
      await waitForPath('/declaration')
      await SubmitApplicationPage.submitApplication()
      // The added sites are charged for, so the payment page: reached only
      // once case management has accepted the whole submission.
      await waitForPayment({ timeout: 2 * 60 * 1000 })
      reportDetails('Submitted', {
        url: await browser.getUrl(),
        text: await mainText()
      })
    })
    progress.bulkSubmitted = true
  })

  it('Test 23: the submission of more than 10 requests pages its Related change requests, this request first on page 1 (Related change requests AC2)', async function () {
    requireStage(this, 'bulkSubmitted', 'the bulk submission was not made')
    const { total } = progress.bulk
    const count = `(${total} requests)`

    await signInToCaseManagement()
    // One of the submission's applications: the organisation can have more
    // than a page of them, so each page of the list is looked through.
    const card = await reportStep(
      `Case management: find an application of the ${total}`,
      async () => {
        let found
        await browser.waitUntil(
          async () => {
            await CmWorkItemsPage.open()
            await CmWorkItemsPage.filterApplications(organisation.name, {
              applicationType: 'in-year-change'
            })
            for (;;) {
              found = (await CmWorkItemsPage.workItems()).find(
                ({ submissionReference }) => submissionReference.endsWith(count)
              )
              const next = $('.govuk-pagination__next a')
              if (found || !(await next.isExisting())) {
                break
              }
              await CmWorkItemsPage.clickAndWaitForNextPage(next)
            }
            return Boolean(found)
          },
          {
            timeout: CASE_MANAGEMENT_TIMEOUT,
            interval: 10000,
            timeoutMsg: `Case management lists no application of a submission ${count}`
          }
        )
        return found
      }
    )
    reportDetails('Application', card)

    const firstPage = await reportStep(
      `Case management: open ${card.reference}'s Related change requests`,
      () => openRelatedRequests(card.workItemId)
    )

    await reportStep(
      'AC2: 10 requests on page 1, this one first, with pagination',
      async () => {
        expect(firstPage).toHaveLength(10)
        expect(firstPage[0].reference).toEqual(card.reference)
        await expect(CmWorkItemPage.relatedRequestsPagination).toBeDisplayed()
      }
    )

    const pages = [firstPage]
    await reportStep('AC2: move through the pages', async () => {
      while (await CmWorkItemPage.relatedRequestsNextPage.isExisting()) {
        await CmWorkItemPage.clickAndWaitForNextPage(
          CmWorkItemPage.relatedRequestsNextPage
        )
        const page = await CmWorkItemPage.relatedRequests()
        reportDetails(`Page ${pages.length + 1}`, {
          url: await browser.getUrl(),
          page
        })
        expect(page.length).toBeGreaterThan(0)
        expect(page.length).toBeLessThanOrEqual(10)
        pages.push(page)
      }
      const references = pages.flat().map(({ reference }) => reference)
      // Every request of the submission, each once.
      expect(references).toHaveLength(total)
      expect(new Set(references).size).toEqual(total)
      expect(pages).toHaveLength(Math.ceil(total / 10))
    })

    await reportStep(
      `AC2: the heading reads "Related requests (${total})"`,
      async () => {
        await expect(CmWorkItemPage.relatedRequestsHeading).toHaveText(
          `Related requests (${total})`
        )
      }
    )
  })
})
