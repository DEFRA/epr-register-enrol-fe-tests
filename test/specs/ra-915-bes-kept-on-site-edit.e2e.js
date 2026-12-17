import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import OverseasReprocessingSitesPage from 'page-objects/overseas-reprocessing-sites.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddOrsCyaPage from 'page-objects/add-ors-cya.page'
import QueryTaskListPage from 'page-objects/query-task-list.page'
import { raiseQuery, getOverseasSites } from '../helpers/case-management.js'
import { submitExporterApplicationForYear } from '../helpers/accreditation-journey.js'
import { continueWizardToCheckYourAnswers } from '../helpers/overseas-site-wizard.js'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import { disposableYear } from '../helpers/disposable-year.js'

// RA-915: editing a site used to remove all its BES evidence whenever its
// country changed. Worst during an overseas sites query, where the operator
// could not upload it again. Now an edit never removes the evidence.
//
// Glass exporter org 50006 on a run-unique year (the ra-903 pattern): the
// submitted application's Vietnam site is the one that needs, and so has, BES
// evidence.
const besFiles = () => $$('[data-testid^="bes-file-"]')

describe('RA-915: changing a site keeps its BES evidence @docker-only', () => {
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

  it("keeps a site's BES evidence when its country is changed during an overseas sites query", async () => {
    await OperatorPage.navigateToExporterAccreditationGlass()
    const { organisationId, applicationId } =
      await submitExporterApplicationForYear(disposableYear(), 'Glass')

    await raiseQuery(organisationId, applicationId, {
      queryNote: 'Please check the overseas site countries.',
      sectionKeys: ['overseas-reprocessing-sites']
    })

    const site = (await getOverseasSites(organisationId, applicationId)).find(
      (candidate) => candidate.siteName.includes('Vietnam')
    )
    const fileIds = site.besEvidence.besEvidenceUploads.map(
      (file) => file.fileId
    )
    expect(fileIds.length).toBeGreaterThan(0)

    await QueryTaskListPage.open(applicationId)
    await QueryTaskListPage.taskLink('task-overseas-sites-bes-evidence').click()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/accreditation/select-overseas-sites')
    )

    await OverseasReprocessingSitesPage.editSite(site.siteId)
    await expect(browser).toHaveUrl(
      expect.stringContaining('/check-your-answers')
    )
    await AddOrsCyaPage.changeLink('location').click()
    await expect(browser).toHaveUrl(expect.stringContaining('/site-location'))
    await AddOrsSiteLocationPage.chooseCountry('China')
    await continueWizardToCheckYourAnswers()
    await AddOrsCyaPage.submit()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/accreditation/select-overseas-sites')
    )
    await expect(
      OverseasReprocessingSitesPage.editSuccessBanner
    ).toBeDisplayed()

    const saved = (await getOverseasSites(organisationId, applicationId)).find(
      (candidate) => candidate.siteId === site.siteId
    )
    expect(saved.country).toBe('China')
    expect(
      saved.besEvidence.besEvidenceUploads.map((file) => file.fileId)
    ).toEqual(fileIds)

    // ...and the operator still sees it on the site.
    await OverseasReprocessingSitesPage.editSite(site.siteId)
    await expect($('[data-testid="bes-section"]')).toBeDisplayed()
    await expect(besFiles()).toBeElementsArrayOfSize(fileIds.length)
  })
})
