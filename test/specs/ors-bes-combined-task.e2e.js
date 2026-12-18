import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import TaskListPage from 'page-objects/tasklist.page'
import OverseasReprocessingSitesPage from 'page-objects/overseas-reprocessing-sites.page'
import ConfirmOverseasSitesPage from 'page-objects/confirm-overseas-sites.page'
import BesEvidencePage from 'page-objects/bes-evidence.page'
import AddOrsCyaPage from 'page-objects/add-ors-cya.page'
import {
  completePrnBusinessPlanSamplingPlan,
  startDisposableGlassExporterApplication,
  submitExporterApplicationForYear
} from '../helpers/accreditation-journey.js'
import {
  completeOverseasSites,
  getOverseasSites,
  raiseQuery
} from '../helpers/case-management.js'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import { disposableYear } from '../helpers/disposable-year.js'
import { uploadEvidenceForSitesNeedingIt } from '../helpers/bes-evidence-journey.js'

// RA-926: outside a query the overseas sites and their BES evidence are one
// task. Evidence is managed on each site's check-your-answers page, and
// confirming the sites is the only point that completes the task.
//
// Same org (50006, Glass exporter) and run-unique disposable year as the other
// BES specs, so it does not race them.
const CYA_PATH = '/check-your-answers'
const SITE_LIST_PATH = '/accreditation/select-overseas-sites'
const besFiles = () => $$('[data-testid^="bes-file-"]')

async function reachSiteList() {
  const { organisationId, applicationId } =
    await startDisposableGlassExporterApplication()
  await completePrnBusinessPlanSamplingPlan({ material: 'Glass' })
  await TaskListPage.overseasSitesLink.click()
  await completeOverseasSites(organisationId, applicationId)
  await browser.refresh()
  return { organisationId, applicationId }
}

async function confirmSites() {
  await OverseasReprocessingSitesPage.continue()
  await expect(browser).toHaveUrl(
    expect.stringContaining('/confirm-overseas-sites')
  )
  await ConfirmOverseasSitesPage.confirmAndContinue()
}

describe('ORS and BES evidence as one task @docker-only', () => {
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

  it('refuses to confirm sites without evidence, then completes once it is uploaded, amended and removed on the site page', async () => {
    const { organisationId, applicationId } = await reachSiteList()
    const tags = await BesEvidencePage.evidenceNeededTags
    expect(tags.length).toBeGreaterThan(0)
    const neededIds = []
    for (const tag of tags) {
      const testId = await tag.getAttribute('data-testid')
      neededIds.push(/bes-needed-(\d+)$/.exec(testId)[1])
    }
    const sites = await getOverseasSites(organisationId, applicationId)
    const neededNames = sites
      .filter((site) => neededIds.includes(String(site.siteId)))
      .map((site) => site.siteName)

    await confirmSites()
    await expect(browser).toHaveUrl(expect.stringContaining(SITE_LIST_PATH))
    await expect(OverseasReprocessingSitesPage.errorSummary).toHaveText(
      expect.stringContaining('Upload evidence of broadly equivalent standards')
    )
    // One entry for each site that needs evidence, each naming its own site.
    const errors = await OverseasReprocessingSitesPage.incompleteSiteErrors
    expect(errors).toHaveLength(neededNames.length)
    for (const name of neededNames) {
      await expect(OverseasReprocessingSitesPage.errorSummary).toHaveText(
        expect.stringContaining(name)
      )
    }

    // The error links to the site, whose page takes the evidence.
    await BesEvidencePage.clickReliably(
      OverseasReprocessingSitesPage.incompleteSiteErrors[0]
    )
    await expect(browser).toHaveUrl(expect.stringContaining(CYA_PATH))
    await expect(BesEvidencePage.siteUploadLink).toBeDisplayed()

    // Two files, so one can be removed; the last cannot.
    await BesEvidencePage.clickReliably(BesEvidencePage.siteUploadLink)
    await BesEvidencePage.uploadFile('business-plan.pdf')
    await BesEvidencePage.selectYes()
    await BesEvidencePage.uploadFile('business-plan.pdf')
    await BesEvidencePage.selectNo()
    await BesEvidencePage.confirmEvidence()
    await expect(browser).toHaveUrl(expect.stringContaining(CYA_PATH))
    await expect(besFiles()).toBeElementsArrayOfSize(2)

    // Amend a file's dates, from the same page.
    await BesEvidencePage.clickReliably($('[data-testid^="bes-amend-"]'))
    await BesEvidencePage.amendForm.waitForDisplayed()
    await BesEvidencePage.updateDate({
      validTo: { day: '30', month: '11', year: '2030' }
    })
    await BesEvidencePage.confirmEvidence()
    await expect(browser).toHaveUrl(expect.stringContaining(CYA_PATH))
    await expect(besFiles()).toBeElementsArrayOfSize(2)

    await AddOrsCyaPage.clickReliably($('[data-testid^="bes-remove-"]'))
    await expect(besFiles()).toBeElementsArrayOfSize(1)
    await expect($('[data-testid="bes-replace-first-hint"]')).toBeDisplayed()
    await AddOrsCyaPage.clickReliably($('[data-testid^="bes-remove-"]'))
    await expect($('[data-testid="error-summary"]')).toHaveText(
      expect.stringContaining('At least one BES evidence file is required')
    )
    await expect(besFiles()).toBeElementsArrayOfSize(1)

    await AddOrsCyaPage.submit()
    await expect(browser).toHaveUrl(expect.stringContaining(SITE_LIST_PATH))

    // Any other site still needing evidence, then the task completes.
    await uploadEvidenceForSitesNeedingIt('business-plan.pdf')
    await confirmSites()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/accreditation/task-list/')
    )
    await expect(TaskListPage.overseasSitesStatus).toHaveText('Completed')
  })

  it('completes without any evidence when no site in the application needs it', async () => {
    await reachSiteList()

    // Withdraw every site that needs evidence, leaving the EU and OECD ones.
    let tags = await BesEvidencePage.evidenceNeededTags
    while (tags.length > 0) {
      const testId = await tags[0].getAttribute('data-testid')
      const siteId = /bes-needed-(\d+)$/.exec(testId)[1]
      await OverseasReprocessingSitesPage.removeFromAccreditation(siteId)
      await browser.waitUntil(
        async () => !(await $(`[data-testid="${testId}"]`).isExisting()),
        { timeout: 10000, timeoutMsg: `Site ${siteId} was not withdrawn` }
      )
      tags = await BesEvidencePage.evidenceNeededTags
    }

    await confirmSites()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/accreditation/task-list/')
    )
    await expect(TaskListPage.overseasSitesStatus).toHaveText('Completed')
  })

  it('shows the evidence read-only on the site list once the application is submitted', async () => {
    await OperatorPage.navigateToExporterAccreditationGlass()
    const { applicationId } = await submitExporterApplicationForYear(
      disposableYear(),
      'Glass'
    )

    await browser.url(`${SITE_LIST_PATH}/${applicationId}`)

    await expect($('[data-testid="read-only-notice"]')).toBeDisplayed()
    await expect($('[data-testid*="-bes-disclosure-"]')).toBeDisplayed()
    await expect(BesEvidencePage.evidenceNeededTags).toBeElementsArrayOfSize(0)
  })

  it('keeps the evidence read-only on the site list while another section is queried', async () => {
    await OperatorPage.navigateToExporterAccreditationGlass()
    const { organisationId, applicationId } =
      await submitExporterApplicationForYear(disposableYear(), 'Glass')
    await raiseQuery(organisationId, applicationId, {
      queryNote: 'Please review the business plan.',
      sectionKeys: ['business-plan']
    })

    await browser.url(`${SITE_LIST_PATH}/${applicationId}`)

    await expect($('[data-testid*="-bes-disclosure-"]')).toBeDisplayed()
    await expect(BesEvidencePage.evidenceNeededTags).toBeElementsArrayOfSize(0)
  })
})
