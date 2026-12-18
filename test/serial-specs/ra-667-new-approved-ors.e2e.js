import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import AddOrsBaselCodesPage from 'page-objects/add-ors-basel-codes.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddOrsRepatriatedLoadsPage from 'page-objects/add-ors-repatriated-loads.page'
import AddOrsSiteContactPage from 'page-objects/add-ors-site-contact.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import BesEvidencePage from 'page-objects/bes-evidence.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import NewOrsAddToAccreditationPage from 'page-objects/new-ors-add-to-accreditation.page'
import NewOrsCheckAnswersPage from 'page-objects/new-ors-check-answers.page'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import PayPage, { PAYMENT_OPTIONS } from 'page-objects/pay.page'
import InYearBankTransferPage from 'page-objects/in-year-bank-transfer.page'
import ChangeRequestsPage from 'page-objects/change-requests.page'
import InYearChangeApplicationPage from 'page-objects/in-year-change-application.page'
// Check your answers' interim section is the update page's, with the same
// test ids, so its interim methods drive both.
import InterimSitesSection from 'page-objects/update-overseas-site.page'

import {
  DOCKER_ONLY_TAG,
  skipDockerOnlyOnDeployedEnvironment
} from '../helpers/docker-only.js'
import { reportDetails, reportStep } from '../helpers/report-step.js'
import { requireStage } from '../helpers/require-stage.js'
import {
  clearSandboxChangeRequests,
  selectedOverseasSiteNames
} from '../helpers/sandbox-mongo.js'
import { readSeededYear } from '../helpers/seeded-year.js'
import { waitForPath, waitForUrl } from '../helpers/wait-for-url.js'
import {
  MANAGE_PATH,
  MATERIAL,
  ORGANISATION_ID,
  ORGANISATION_NAME,
  OVERSEAS_SITES_PATH
} from '../fixtures/in-year-update-org.js'

// RA-667: an operator with an approved accreditation adds a brand-new ORS
// and, answering Yes to "add it to your accreditation?", gives the
// accreditation answers, up to check your answers. Org 50025
// (test/fixtures/in-year-update-org.js) is an accredited Plastic exporter,
// so conditions of export are never asked.
//
//   1  the registration steps, then the question (refusing no answer), Yes,
//      Basel codes and rejected loads, then check your answers
//   2  check your answers lists the accreditation answers with Change, and
//      not the question; changing one returns to it
//   2a (task 012) check your answers says no interim sites have been added;
//      add Vigo Depot ("name, country, R codes", Change | Remove, no tag),
//      change it, add and remove another; Vigo Hub goes on with the ORS
//   2b (RA-902) BES evidence is offered for every ORS added to the
//      accreditation: a site in the EU (Lisbon) is asked for it after the
//      rejected loads, can skip it, and check your answers shows it as Not
//      provided without a tag
//   3  a site outside the EU and OECD needs BES evidence: its step follows
//      the rejected loads, and until it is given check your answers marks it
//      Missing information and Continue goes to it rather than the change
//      application
//   4  the first goes on to the change application
//   5  (task 010) beside a new registered ORS, the change application charges
//      only the approved one: £328.00 and "-", a total of £328.00
//   6  the declaration goes on to pay; by bank transfer it is £328.00, and
//      the ORS list shows both new ORSs as only Submitted (AC07, AC10: not
//      Approved or Registered), and neither is selected on the accreditation
//   7  (RA-899) the submitted in-year change application, opened from the
//      change requests list, labels them New approved ORS and New registered
//      ORS
//
// Case management (task 010 onwards) is covered by the mgmt-tests specs. The
// run first deletes 50025's change requests from the sandbox's MongoDB.
// It runs serially: RA-659's spec drives 50025 too, and each deletes the
// other's draft when it starts.

const LISBON = {
  siteName: 'Lisbon Approved Plastics Lda',
  addressLine1: '1 Rua Nova',
  townOrCity: 'Lisbon',
  country: 'Portugal',
  coordinates: '38.7223, -9.1393',
  contactName: 'Ana Silva',
  contactEmail: 'ana.silva@example.com'
}

const MUMBAI = {
  siteName: 'Mumbai Approved Plastics Pvt',
  addressLine1: '12 Ring Road',
  townOrCity: 'Mumbai',
  country: 'India',
  coordinates: '19.0760, 72.8777',
  contactName: 'Ravi Patel',
  contactEmail: 'ravi.patel@example.com'
}

const PORTO = {
  siteName: 'Porto Registered Plastics Lda',
  addressLine1: '5 Rua Alta',
  townOrCity: 'Porto',
  country: 'Portugal',
  coordinates: '41.1579, -8.6291',
  contactName: 'Rui Costa',
  contactEmail: 'rui.costa@example.com'
}

const NEW_SITE_ITEM_PATH = /\/new-overseas-site\/([0-9a-f-]{36})\//

// The registration steps and Yes, up to the Basel codes. Returns the item id.
async function startApprovedOrs(ors) {
  await browser.url(OVERSEAS_SITES_PATH)
  await ManageOverseasSitesPage.clickAndWaitForNextPage(
    ManageOverseasSitesPage.addNewSiteButton
  )
  await waitForPath('/new-overseas-site')
  await AddOrsSiteNamePage.enterSiteName(ors.siteName)
  await AddOrsSiteNamePage.continue()
  await waitForPath('/location')
  const itemId = NEW_SITE_ITEM_PATH.exec(await browser.getUrl())[1]
  await AddOrsSiteLocationPage.enterLocation(ors)
  await AddOrsSiteLocationPage.continue()
  await waitForPath('/contact-details')
  await AddOrsSiteContactPage.enterContactDetails({
    name: ors.contactName,
    email: ors.contactEmail
  })
  await AddOrsSiteContactPage.continue()
  await waitForPath('/recycling-operations')
  await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
  await AddOrsRecyclingOperationPage.continue()
  await waitForPath('/add-to-accreditation')
  return itemId
}

async function giveAccreditationAnswers() {
  await AddOrsBaselCodesPage.enterCodes(['B3011'])
  await AddOrsBaselCodesPage.continue()
  await waitForPath('/rejected-loads')
  await AddOrsRepatriatedLoadsPage.enterDescription(
    'Returned to the UK by the original carrier.'
  )
  await AddOrsRepatriatedLoadsPage.continue()
}

describe(`RA-667: add a new ORS to the accreditation ${DOCKER_ONLY_TAG}`, () => {
  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  const progress = {}
  let lisbonItemId
  let mumbaiItemId
  let portoItemId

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

  it('asks whether to add it to the accreditation, then takes Yes through the accreditation answers', async () => {
    lisbonItemId = await startApprovedOrs(LISBON)

    await reportStep(
      'The question starts unanswered, refuses no answer, then takes Yes',
      async () => {
        // po9.19: nothing is pre-selected, and an answer is required.
        await expect(NewOrsAddToAccreditationPage.yesRadio).not.toBeSelected()
        await expect(NewOrsAddToAccreditationPage.noRadio).not.toBeSelected()
        await NewOrsAddToAccreditationPage.continue()
        await expect(NewOrsAddToAccreditationPage.errorSummary).toBeDisplayed()
        await expect(NewOrsAddToAccreditationPage.errorMessage).toHaveText(
          expect.stringContaining(
            'Select whether to also add this overseas reprocessing site to your accreditation'
          )
        )
        await NewOrsAddToAccreditationPage.answer(true)
        await waitForPath('/basel-codes')
      }
    )

    await reportStep('Returning to the question shows Yes', async () => {
      await NewOrsAddToAccreditationPage.open(MANAGE_PATH, lisbonItemId)
      await expect(NewOrsAddToAccreditationPage.yesRadio).toBeSelected()
      await expect(NewOrsAddToAccreditationPage.noRadio).not.toBeSelected()
      await NewOrsAddToAccreditationPage.continue()
      await waitForPath('/basel-codes')
    })

    await reportStep('Basel codes and rejected loads', async () => {
      await AddOrsBaselCodesPage.continue()
      await expect(AddOrsBaselCodesPage.errorSummary).toBeDisplayed()
      await giveAccreditationAnswers()
      // Plastic: no conditions of export. RA-902: BES evidence is offered for
      // Portugal too, but optional, so it can be skipped.
      await waitForPath('/bes-evidence')
      await BesEvidencePage.saveAndComeLater()
      await waitForPath('/check-your-answers')
    })
    progress.steps = true
  })

  it('lists the accreditation answers with Change, and not the question', async function () {
    requireStage(this, progress, 'steps')
    await expect(NewOrsCheckAnswersPage.rowValue('basel-codes')).toHaveText(
      'B3011'
    )
    await expect(NewOrsCheckAnswersPage.rowValue('rejected-loads')).toHaveText(
      'Returned to the UK by the original carrier.'
    )
    await expect(
      NewOrsCheckAnswersPage.rowValue('conditions-of-export')
    ).not.toExist()
    // RA-902: optional for this EU site, so Not provided and no tag.
    await expect(NewOrsCheckAnswersPage.rowValue('bes-evidence')).toHaveText(
      'Not provided'
    )
    await expect(
      NewOrsCheckAnswersPage.rowMissingTag('bes-evidence')
    ).not.toExist()
    await expect(NewOrsCheckAnswersPage.changeLink('basel-codes')).toExist()
    await expect($('body')).not.toHaveText(
      expect.stringContaining(
        'Do you also want to add it to your accreditation'
      )
    )

    await NewOrsCheckAnswersPage.change('rejected-loads')
    await waitForPath('/rejected-loads')
    await AddOrsRepatriatedLoadsPage.enterDescription(
      'Returned to the UK and recycled at the exporter’s own site.'
    )
    await AddOrsRepatriatedLoadsPage.continue()
    await waitForPath('/check-your-answers')
    await expect(NewOrsCheckAnswersPage.rowValue('rejected-loads')).toHaveText(
      'Returned to the UK and recycled at the exporter’s own site.'
    )
    progress.answers = true
  })

  it('adds, changes and removes interim sites on check your answers', async function () {
    requireStage(this, progress, 'answers')
    await expect($('[data-testid="interim-sites-heading"]')).toHaveText(
      'Interim sites (0)'
    )
    await expect($('[data-testid="no-interim-sites"]')).toHaveText(
      'No interim sites have been added.'
    )
    await expect($('[data-testid="add-interim-site"]')).toHaveText(
      'Add an interim site'
    )

    await InterimSitesSection.newInterimSite({
      siteName: 'Vigo Depot',
      country: 'Spain',
      codes: ['R13']
    })
    await waitForPath('/check-your-answers')
    const vigo = await InterimSitesSection.addedInterimKey('Vigo Depot')
    await expect(InterimSitesSection.interimLine(vigo)).toHaveText(
      'Vigo Depot, Spain, R13'
    )
    await expect(InterimSitesSection.interimState(vigo)).not.toExist()
    await expect(InterimSitesSection.interimAction(vigo, 'change')).toExist()
    await expect(InterimSitesSection.interimAction(vigo, 'remove')).toExist()

    await InterimSitesSection.changeInterim(vigo)
    await InterimSitesSection.fill({ siteName: 'Vigo Hub' })
    await InterimSitesSection.continue()
    await waitForPath('/check-your-answers')
    await expect(InterimSitesSection.interimLine(vigo)).toHaveText(
      'Vigo Hub, Spain, R13'
    )

    await InterimSitesSection.newInterimSite({
      siteName: 'Bilbao Depot',
      country: 'Spain',
      codes: ['R13']
    })
    await waitForPath('/check-your-answers')
    const bilbao = await InterimSitesSection.addedInterimKey('Bilbao Depot')
    await InterimSitesSection.removeInterim(bilbao)
    await waitForPath('/check-your-answers')
    await expect($('[data-testid="interim-sites-heading"]')).toHaveText(
      'Interim sites (1)'
    )
    await expect(InterimSitesSection.interimRows).toBeElementsArrayOfSize(1)
    progress.interims = true
  })

  it('needs BES evidence for a site outside the EU and OECD before going on', async function () {
    requireStage(this, progress, 'answers')
    mumbaiItemId = await startApprovedOrs(MUMBAI)
    await NewOrsAddToAccreditationPage.answer(true)
    await waitForPath('/basel-codes')
    await giveAccreditationAnswers()
    await waitForPath('/bes-evidence')

    await BesEvidencePage.saveAndComeLater()
    await waitForPath('/check-your-answers')
    // RA-902: required here, so marked for completion, not just greyed out.
    await expect(
      NewOrsCheckAnswersPage.rowMissingTag('bes-evidence')
    ).toHaveText('Missing information')
    await NewOrsCheckAnswersPage.continue()
    await waitForPath('/bes-evidence')
    progress.bes = true
  })

  it('goes on to the change application once the answers are complete', async function () {
    requireStage(this, progress, 'answers')
    await browser.url(
      `${MANAGE_PATH}/new-overseas-site/${lisbonItemId}/check-your-answers`
    )
    await NewOrsCheckAnswersPage.continue()
    await waitForPath('/change-application')
  })

  it('charges only the new approved ORS beside a new registered one', async function () {
    requireStage(this, progress, 'bes')
    // The Mumbai ORS still needs its BES evidence, so it leaves the application.
    await AccreditationRequestsPage.removeRequest(mumbaiItemId)
    await waitForPath('/change-application')

    portoItemId = await startApprovedOrs(PORTO)
    await reportStep(
      'Unanswered, the new ORS is incomplete until the question is answered',
      async () => {
        // po9.19: an unanswered question is not taken as No.
        await browser.url(`${MANAGE_PATH}/change-application`)
        await AccreditationRequestsPage.continue()
        await expect(
          AccreditationRequestsPage.errorRequest(portoItemId)
        ).toBeDisplayed()
        await browser.url(
          `${MANAGE_PATH}/new-overseas-site/${portoItemId}/check-your-answers`
        )
        await NewOrsCheckAnswersPage.continue()
        await waitForPath('/add-to-accreditation')
      }
    )
    await NewOrsAddToAccreditationPage.answer(false)
    await waitForPath('/check-your-answers')
    await reportStep('Returning to the question shows No', async () => {
      await NewOrsAddToAccreditationPage.open(MANAGE_PATH, portoItemId)
      await expect(NewOrsAddToAccreditationPage.noRadio).toBeSelected()
      await expect(NewOrsAddToAccreditationPage.yesRadio).not.toBeSelected()
      await NewOrsAddToAccreditationPage.continue()
      await waitForPath('/check-your-answers')
    })
    // Task 012: a new registered ORS has no interim sites.
    await expect($('[data-testid="interim-sites-heading"]')).not.toExist()
    await NewOrsCheckAnswersPage.continue()
    await waitForPath('/change-application')

    await expect(
      AccreditationRequestsPage.requestType(lisbonItemId)
    ).toHaveText('New approved ORS')
    await expect(
      AccreditationRequestsPage.requestCharge(lisbonItemId)
    ).toHaveText('£328.00')
    await expect(AccreditationRequestsPage.requestType(portoItemId)).toHaveText(
      'New registered ORS'
    )
    await expect(
      AccreditationRequestsPage.requestCharge(portoItemId)
    ).toHaveText('-')
    await expect(AccreditationRequestsPage.chargeInset).toBeDisplayed()
    await expect(AccreditationRequestsPage.chargeTotal).toHaveText('£328.00')
    progress.charged = true
  })

  it('submits through the payment route and shows the new approved ORS as Submitted', async function () {
    requireStage(this, progress, 'charged')
    await AccreditationRequestsPage.continue()
    await waitForPath('/declaration')
    await SubmitApplicationPage.submitApplication()
    await waitForPath('/pay')
    await PayPage.payByBankTransfer(PAYMENT_OPTIONS.cardOrBankTransfer)
    await waitForPath('/bank-transfer')
    await expect(InYearBankTransferPage.bankAmount).toHaveText('£328.00')
    await expect(InYearBankTransferPage.paymentReference).not.toHaveText('')

    await browser.url(OVERSEAS_SITES_PATH)
    // RA-667 AC07, AC10: pending until granted, not approved or registered,
    // so each new row's Status is "-" (RA-876). A bank transfer choice records
    // no payment, so each still offers "View and pay".
    for (const itemId of [lisbonItemId, portoItemId]) {
      const siteId = `new-${itemId}`
      await expect(ManageOverseasSitesPage.siteStatusCell(siteId)).toHaveText(
        '-'
      )
      await expect(ManageOverseasSitesPage.orsStatusTag(siteId)).not.toExist()
      await expect(ManageOverseasSitesPage.payRequestLink(siteId)).toExist()
    }

    await reportStep(
      'Neither new ORS is selected on the accreditation',
      async () => {
        const selected = await selectedOverseasSiteNames(ORGANISATION_ID)
        reportDetails('ORSs selected on the accreditation', selected)
        // The seeded accredited ORSs are, so the query reads the right record.
        expect(selected.length).toBeGreaterThan(0)
        expect(selected).not.toContain(LISBON.siteName)
        expect(selected).not.toContain(PORTO.siteName)
      }
    )
    progress.submitted = true
  })

  it('labels each new ORS with its own type on the submitted change application', async function () {
    requireStage(this, progress, 'submitted')
    // Unpaid, each row's action is "View and pay", to the application page.
    await ChangeRequestsPage.open(`${MANAGE_PATH}/change-requests`)
    await expect(ChangeRequestsPage.viewLink(lisbonItemId)).toHaveText(
      expect.stringContaining('View and pay')
    )
    await ChangeRequestsPage.clickAndWaitForNextPage(
      ChangeRequestsPage.viewLink(lisbonItemId)
    )
    await waitForUrl(
      (url) => /\/change-applications\/[^/]+$/.test(new URL(url).pathname),
      'Did not reach the change application',
      { timeout: 30000 }
    )
    await expect(InYearChangeApplicationPage.pageHeading).toHaveText(
      'In-year change application'
    )
    // RA-899: not "Add registered ORS to accreditation" for both.
    await expect(
      InYearChangeApplicationPage.requestType(lisbonItemId)
    ).toHaveText('New approved ORS')
    await expect(
      InYearChangeApplicationPage.requestType(portoItemId)
    ).toHaveText('New registered ORS')
  })
})
