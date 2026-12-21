import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import TaskListPage from 'page-objects/tasklist.page'
import OverseasReprocessingSitesPage from 'page-objects/overseas-reprocessing-sites.page'
import ConfirmOverseasSitesPage from 'page-objects/confirm-overseas-sites.page'
import BesEvidencePage from 'page-objects/bes-evidence.page'
import QueryTaskListPage from 'page-objects/query-task-list.page'
import QueryDeclarationPage from 'page-objects/query-declaration.page'
import {
  getApplication,
  raiseQuery,
  completeOverseasSites,
  getOverseasSites
} from '../helpers/case-management.js'
import { addOverseasSiteViaWizard } from '../helpers/overseas-site-wizard.js'
import { submitExporterApplicationForYear } from '../helpers/accreditation-journey.js'
import { uploadEvidenceForSitesNeedingIt } from '../helpers/bes-evidence-journey.js'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import { disposableYear } from '../helpers/disposable-year.js'

// RA-926: a site outside the EU and OECD, such as Algeria, needs BES evidence
// in a query as much as in a first submission. Confirming the sites and
// resubmitting are both refused until the evidence is uploaded and has passed
// the virus scan. The evidence is managed on the site's own page.
//
// Disposable year on org 50006, like ra-903-ors-only-query.e2e.js.
const NEW_SITE_NAME = 'RA-926 Algiers Glass Recycling'
const SITE_LIST_PATH = '/accreditation/select-overseas-sites'

describe('RA-926: BES evidence is required in a query @docker-only', () => {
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

  it('refuses to confirm the sites and to resubmit until the Algerian site has evidence', async () => {
    await OperatorPage.navigateToExporterAccreditationGlass()
    const {
      organisationId,
      registrationId,
      materialType,
      year,
      applicationId
    } = await submitExporterApplicationForYear(disposableYear(), 'Glass')

    await raiseQuery(organisationId, applicationId, {
      queryNote: 'Please review the overseas sites.',
      sectionKeys: ['overseas-reprocessing-sites']
    })

    await QueryTaskListPage.open(applicationId)
    await QueryTaskListPage.taskLink('task-overseas-sites-bes-evidence').click()
    await expect(browser).toHaveUrl(expect.stringContaining(SITE_LIST_PATH))
    await completeOverseasSites(organisationId, applicationId)

    await addOverseasSiteViaWizard({
      siteName: NEW_SITE_NAME,
      addressLine1: '1 Rue Didouche Mourad',
      townOrCity: 'Algiers',
      country: 'Algeria',
      coordinates: '36.7538, 3.0588',
      contactName: 'Amine Haddad',
      contactEmail: 'amine.haddad@example.com',
      contactPhone: '+213 21 12 34 56',
      operationCode: 'R5',
      repatriatedLoadsDescription:
        'Rejected loads are returned within 30 days at our expense.'
    })

    // The site can be saved without evidence, and is then tagged.
    await expect(BesEvidencePage.evidenceNeededTags).toBeElementsArrayOfSize(1)

    // Confirming the sites is refused, and the list names the site.
    await OverseasReprocessingSitesPage.continue()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/confirm-overseas-sites')
    )
    await ConfirmOverseasSitesPage.confirmAndContinue()
    await expect(browser).toHaveUrl(expect.stringContaining(SITE_LIST_PATH))
    await expect(OverseasReprocessingSitesPage.errorSummary).toHaveText(
      expect.stringContaining(NEW_SITE_NAME)
    )

    // So is going on to the declaration from the query task list.
    await QueryTaskListPage.open(applicationId)
    await QueryTaskListPage.continueToDeclaration()
    await expect(browser).toHaveUrl(expect.stringContaining(SITE_LIST_PATH))
    await expect(OverseasReprocessingSitesPage.errorSummary).toHaveText(
      expect.stringContaining(NEW_SITE_NAME)
    )

    // The error links to the site's own page, where the evidence is uploaded.
    await uploadEvidenceForSitesNeedingIt('business-plan.pdf')
    await OverseasReprocessingSitesPage.continue()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/confirm-overseas-sites')
    )
    await ConfirmOverseasSitesPage.confirmAndContinue()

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
    await expect(browser).toHaveUrl(
      expect.stringContaining(
        `/operator-accreditation/${organisationId}/${registrationId}/${materialType}/${year}`
      )
    )

    await TaskListPage.open(applicationId)
    await expect(TaskListPage.besStatus).toHaveText('Completed')
    await expect(TaskListPage.overseasSitesStatus).toHaveText('Completed')

    const resubmitted = await getApplication(organisationId, applicationId)
    expect(resubmitted.besEvidence.sectionStatus).toBe('Completed')
    const newSite = (
      await getOverseasSites(organisationId, applicationId)
    ).find((site) => site.siteName === NEW_SITE_NAME)
    expect(newSite.besEvidence.besEvidenceUploads.length).toBeGreaterThan(0)
  })
})
