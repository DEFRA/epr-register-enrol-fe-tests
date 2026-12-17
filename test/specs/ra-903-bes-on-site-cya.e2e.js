import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import OverseasReprocessingSitesPage from 'page-objects/overseas-reprocessing-sites.page'
import ConfirmOverseasSitesPage from 'page-objects/confirm-overseas-sites.page'
import BesEvidencePage from 'page-objects/bes-evidence.page'
import QueryTaskListPage from 'page-objects/query-task-list.page'
import QueryDeclarationPage from 'page-objects/query-declaration.page'
import AddOrsCyaPage from 'page-objects/add-ors-cya.page'
import {
  getApplication,
  raiseQuery,
  completeOverseasSites,
  getOverseasSites
} from '../helpers/case-management.js'
import { submitExporterApplicationForYear } from '../helpers/accreditation-journey.js'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import { disposableYear } from '../helpers/disposable-year.js'

// RA-903: in a query, a saved site's check-your-answers page shows its BES
// evidence, which can be uploaded and removed there. Confirming the sites still
// leads to the BES upload.
const CYA_PATH = '/check-your-answers'

const besFiles = () => $$('[data-testid^="bes-file-"]')

async function openSite(siteId) {
  await $(`a[href$="/edit/${siteId}"]`).click()
  await expect(browser).toHaveUrl(expect.stringContaining(CYA_PATH))
}

describe('RA-903: BES evidence from the site check-your-answers page @docker-only', () => {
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

  it('lets the operator upload and remove BES evidence on a site while answering a query', async () => {
    await OperatorPage.navigateToExporterAccreditationGlass()
    const { organisationId, applicationId } =
      await submitExporterApplicationForYear(disposableYear(), 'Glass')

    await raiseQuery(organisationId, applicationId, {
      queryNote: 'Please review the overseas sites.',
      sectionKeys: ['overseas-reprocessing-sites']
    })

    await QueryTaskListPage.open(applicationId)
    await QueryTaskListPage.taskLink('task-overseas-sites-bes-evidence').click()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/accreditation/select-overseas-sites')
    )
    await completeOverseasSites(organisationId, applicationId)

    const sites = await getOverseasSites(organisationId, applicationId)
    const needsBes = sites.find((site) => site.siteName.includes('Vietnam'))
    const oecd = sites.find((site) => site.siteName.includes('Japan'))
    const originalFileId = needsBes.besEvidence.besEvidenceUploads[0].fileId

    await openSite(needsBes.siteId)
    await expect($('[data-testid="bes-section"]')).toBeDisplayed()
    await expect(besFiles()).toBeElementsArrayOfSize(1)

    await $('[data-testid="bes-upload-link"]').click()
    await BesEvidencePage.uploadFile('business-plan.pdf', {
      baseName: 'ra-903-second-evidence'
    })
    await BesEvidencePage.selectNo()
    await BesEvidencePage.confirmEvidence()
    await expect(browser).toHaveUrl(expect.stringContaining(CYA_PATH))
    await expect(besFiles()).toBeElementsArrayOfSize(2)

    await AddOrsCyaPage.clickReliably(
      $(`[data-testid="bes-remove-${originalFileId}"]`)
    )
    await expect(besFiles()).toBeElementsArrayOfSize(1)

    // The last file can't be removed.
    await AddOrsCyaPage.clickReliably($('[data-testid^="bes-remove-"]'))
    await expect($('[data-testid="error-summary"]')).toHaveText(
      expect.stringContaining('At least one BES evidence file is required')
    )
    await expect(besFiles()).toBeElementsArrayOfSize(1)

    await $('[data-testid="cancel-link"]').click()
    await openSite(oecd.siteId)
    await expect($('[data-testid="bes-status"]')).toHaveText(
      expect.stringContaining('Not required for application')
    )
    await expect($('[data-testid="bes-upload-link"]')).toBeDisplayed()

    await AddOrsCyaPage.submit()
    await OverseasReprocessingSitesPage.continue()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/confirm-overseas-sites')
    )
    await ConfirmOverseasSitesPage.confirmAndContinue()
    await expect(browser).toHaveUrl(
      expect.stringContaining(
        '/accreditation/upload-evidence-for-overseas-site/'
      )
    )
    // Evidence was added on the site pages, so every site is done here.
    await expect($$('.govuk-tag--grey')).toBeElementsArrayOfSize(0)
    await BesEvidencePage.clickReliably(BesEvidencePage.continueButton)

    await browser.waitUntil(
      async () =>
        (await browser.getUrl()).includes('/accreditation/query-task-list/'),
      { timeout: 10000, timeoutMsg: 'Did not return to query task list' }
    )
    await QueryTaskListPage.continueToDeclaration()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/accreditation/query-declaration/')
    )
    await QueryDeclarationPage.submitResubmission({
      role: 'Compliance Officer'
    })
    await browser.waitUntil(
      async () => (await browser.getUrl()).includes('/operator-accreditation/'),
      { timeout: 10000, timeoutMsg: 'Resubmission did not complete' }
    )

    const resubmitted = await getApplication(organisationId, applicationId)
    expect(resubmitted.besEvidence.sectionStatus).toBe('Completed')
    expect(resubmitted.overseasSites.sectionStatus).toBe('Completed')
    const uploads = (
      await getOverseasSites(organisationId, applicationId)
    ).find((site) => site.siteId === needsBes.siteId).besEvidence
      .besEvidenceUploads
    expect(uploads.length).toBe(1)
    expect(uploads[0].fileId).not.toBe(originalFileId)
    expect(resubmitted.query.querySubmissions.at(-1).sectionKeys).toEqual(
      expect.arrayContaining([
        'overseas-reprocessing-sites',
        'broadly-equivalent-standards'
      ])
    )
  })
})
