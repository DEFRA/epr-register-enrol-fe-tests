import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import TaskListPage from 'page-objects/tasklist.page'
import OverseasReprocessingSitesPage from 'page-objects/overseas-reprocessing-sites.page'
import ConfirmOverseasSitesPage from 'page-objects/confirm-overseas-sites.page'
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
import { STATUS_TAG_CLASSES } from '../helpers/status-tags.js'

// RA-903: queries raised before RA-698 set only one of the overseas
// reprocessing sites (ORS) and BES sections to Queried. The operator could then
// not upload BES evidence, because the BES page and the backend each decided
// editability from the BES section's own status. The two are answered as a
// pair: if either is queried, both are editable and both go back to the
// regulator on resubmit.
//
// raiseQuery reproduces the pre-RA-698 shape by sending the ORS key alone.
// Disposable year on org 50006, like ra-583-bes-status-after-resubmit.e2e.js,
// so it doesn't race other specs that use the same org.
const NEW_SITE_NAME = 'RA-903 Hanoi Glass Recycling'

describe('RA-903: BES evidence on an ORS-only query @docker-only', () => {
  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  let organisationId
  let registrationId
  let materialType
  let year
  let applicationId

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

  function landingUrl() {
    return `/operator-accreditation/${organisationId}/${registrationId}/${materialType}/${year}`
  }

  it('lets the operator upload BES evidence and resubmit both sections when only the overseas sites were queried', async () => {
    await OperatorPage.navigateToExporterAccreditationGlass()
    year = disposableYear()
    ;({ organisationId, registrationId, materialType, applicationId } =
      await submitExporterApplicationForYear(year, 'Glass'))

    await raiseQuery(organisationId, applicationId, {
      queryNote: 'Please review the overseas sites.',
      sectionKeys: ['overseas-reprocessing-sites']
    })

    await QueryTaskListPage.open(applicationId)
    await expect(
      QueryTaskListPage.taskTag('task-overseas-sites-bes-evidence')
    ).toHaveText('Queried')
    await expect(
      QueryTaskListPage.taskTag('task-overseas-sites-bes-evidence')
    ).toHaveElementClass(STATUS_TAG_CLASSES.Queried)

    await QueryTaskListPage.taskLink('task-overseas-sites-bes-evidence').click()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/accreditation/select-overseas-sites')
    )
    await completeOverseasSites(organisationId, applicationId)

    // The ticket's repro: a new site outside the EU and OECD needs BES
    // evidence, which an ORS-only query used to refuse.
    await addOverseasSiteViaWizard({
      siteName: NEW_SITE_NAME,
      addressLine1: '12 Nguyen Trai',
      townOrCity: 'Hanoi',
      country: 'Vietnam',
      coordinates: '21.0285, 105.8542',
      contactName: 'Linh Tran',
      contactEmail: 'linh.tran@example.com',
      contactPhone: '+84 24 1234 5678',
      operationCode: 'R5',
      repatriatedLoadsDescription:
        'Rejected loads are returned within 30 days at our expense.'
    })
    await OverseasReprocessingSitesPage.continue()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/confirm-overseas-sites')
    )

    await ConfirmOverseasSitesPage.confirmAndContinue()

    // Confirming is refused while the new site has no evidence: the site list
    // names it.
    await expect(browser).toHaveUrl(
      expect.stringContaining('/accreditation/select-overseas-sites')
    )
    await expect($('[data-testid="error-summary"]')).toHaveText(
      expect.stringContaining(NEW_SITE_NAME)
    )

    // Evidence is managed from the site itself.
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

    await expect(browser).toHaveUrl(expect.stringContaining(landingUrl()))

    await TaskListPage.open(applicationId)
    await expect(TaskListPage.besStatus).toHaveText('Completed')
    await expect(TaskListPage.overseasSitesStatus).toHaveText('Completed')

    const resubmitted = await getApplication(organisationId, applicationId)
    expect(resubmitted.besEvidence.sectionStatus).toBe('Completed')
    expect(resubmitted.overseasSites.sectionStatus).toBe('Completed')
    const newSite = (
      await getOverseasSites(organisationId, applicationId)
    ).find((site) => site.siteName === NEW_SITE_NAME)
    expect(newSite.besEvidence.besEvidenceUploads.length).toBeGreaterThan(0)

    const submission = resubmitted.query.querySubmissions.at(-1)
    expect(submission.sectionKeys).toEqual(
      expect.arrayContaining([
        'overseas-reprocessing-sites',
        'broadly-equivalent-standards'
      ])
    )
  })
})
