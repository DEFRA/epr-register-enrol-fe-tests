import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import OverseasReprocessingSitesPage from 'page-objects/overseas-reprocessing-sites.page'
import ConfirmOverseasSitesPage from 'page-objects/confirm-overseas-sites.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddOrsCyaPage from 'page-objects/add-ors-cya.page'
import {
  completeOverseasSites,
  getOverseasSite,
  getOverseasSites
} from '../helpers/case-management.js'
import { openApplicationForYear } from '../helpers/accreditation-journey.js'
import {
  addOverseasSiteViaWizard,
  openSiteLocationToChange,
  saveChangedSite
} from '../helpers/overseas-site-wizard.js'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import { disposableYear } from '../helpers/disposable-year.js'

// RA-914, RA-916 and RA-917: sites carried over from Re/Ex come with whatever
// the operator gave Re/Ex, and an operator must be able to keep it.
// - RA-916: a country spelled differently from our list (Türkiye) shows as the
//   list entry (Turkey); one the list lacks (Hong Kong) is added and selected.
// - RA-917: any town or city with a letter in it is valid: Frankfurt (Oder),
//   ’s-Hertogenbosch.
// - RA-914: coordinates saved with more than 10 decimal places are shown and
//   saved trimmed to 10. The backend trims them when it saves or reads them, so
//   the frontend never gets more than 10; its own trimming is unit tested.
//
// Glass exporter org 50006 on a run-unique year (the ra-597 pattern): a fresh
// application whose four Re/Ex sites are completed, and three of them given
// carried-over details, once, through the backend. Each is keyed by what it
// tests; stubCountry is the country in the name of the Re/Ex site it is given to.
const CARRIED_OVER = {
  turkiye: { stubCountry: 'Germany', details: { country: 'Türkiye' } },
  hongKong: { stubCountry: 'France', details: { country: 'Hong Kong' } },
  punctuatedTown: {
    stubCountry: 'Japan',
    details: {
      townOrCity: 'Frankfurt (Oder)',
      coordinates: '52.34711234567891, 14.55069876543219'
    }
  }
}
const TRIMMED_COORDINATES = '52.3471123456, 14.5506987654'

describe('RA-914/916/917: carried-over site details can be kept and saved @docker-only', () => {
  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  let year
  let organisationId
  let applicationId
  let siteIds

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

  const listUrl = () => `/accreditation/select-overseas-sites/${applicationId}`

  const savedSite = (siteId) =>
    getOverseasSite(organisationId, applicationId, siteId)

  // Every test logs in afresh, and the pages need the session that visiting
  // the landing page creates, so each test returns to the application: the
  // same one every time, as the year is fixed on the first call, which also
  // seeds the carried-over details.
  async function openApplicationSites() {
    await OperatorPage.navigateToExporterAccreditationGlass()
    const firstVisit = !year
    year ??= disposableYear()
    ;({ organisationId, applicationId } = await openApplicationForYear(year))

    if (firstVisit) {
      const sites = await getOverseasSites(organisationId, applicationId)
      siteIds = {}
      const overrides = {}
      for (const [key, { stubCountry, details }] of Object.entries(
        CARRIED_OVER
      )) {
        const site = sites.find((candidate) =>
          candidate.siteName.includes(`(${stubCountry})`)
        )
        expect(site).toBeDefined()
        siteIds[key] = site.siteId
        overrides[site.siteId] = details
      }
      await completeOverseasSites(organisationId, applicationId, overrides)
    }

    await browser.url(listUrl())
  }

  it('RA-916: shows a Türkiye site with Turkey selected, and saves it as Turkey', async () => {
    await openApplicationSites()
    await openSiteLocationToChange(siteIds.turkiye)

    expect(await AddOrsSiteLocationPage.selectedCountry()).toBe('Turkey')
    await saveChangedSite()

    expect((await savedSite(siteIds.turkiye)).country).toBe('Turkey')
  })

  it('RA-916: shows a Hong Kong site with Hong Kong selected, though the list lacks it, and saves it unchanged', async () => {
    await openApplicationSites()
    await openSiteLocationToChange(siteIds.hongKong)

    expect(await AddOrsSiteLocationPage.selectedCountry()).toBe('Hong Kong')
    await saveChangedSite()

    expect((await savedSite(siteIds.hongKong)).country).toBe('Hong Kong')
  })

  // A name pasted into the country box and never picked from the list is not
  // a country we know, so the page asks for one rather than saving the country
  // picked before it (Afghanistan).
  it('RA-916: refuses a pasted country the list lacks (Türkiye) with "Enter the country"', async () => {
    await openApplicationSites()

    await OverseasReprocessingSitesPage.addNewOrsButton.waitForDisplayed()
    await OverseasReprocessingSitesPage.addNewOrsButton.click()
    await AddOrsSiteNamePage.enterSiteName('RA-916 Pasted Country AS')
    await AddOrsSiteNamePage.continue()
    await AddOrsSiteLocationPage.chooseCountry('Afghanistan')
    await AddOrsSiteLocationPage.addressLine1Input.setValue('Liman Caddesi 1')
    await AddOrsSiteLocationPage.townOrCityInput.setValue('Izmir')
    await AddOrsSiteLocationPage.coordinatesInput.setValue('38.4237, 27.1428')
    await AddOrsSiteLocationPage.pasteCountry('Türkiye')
    await AddOrsSiteLocationPage.continue()

    await expect(browser).toHaveUrl(expect.stringContaining('/site-location'))
    await expect(AddOrsSiteLocationPage.errorSummary).toHaveText(
      expect.stringContaining('Enter the country')
    )
    await expect(AddOrsSiteLocationPage.countryError).toHaveText(
      expect.stringContaining('Enter the country')
    )
  })

  it('RA-914/917: a saved site with a punctuated town and over-long coordinates, trimmed by the backend, is not Incomplete and shows and saves them trimmed', async () => {
    await openApplicationSites()

    await expect(
      OverseasReprocessingSitesPage.incompleteTags
    ).toBeElementsArrayOfSize(0)

    await OverseasReprocessingSitesPage.editSite(siteIds.punctuatedTown)
    await expect(AddOrsCyaPage.errorSummary).not.toBeExisting()
    await expect(AddOrsCyaPage.locationRow).toHaveText(
      expect.stringContaining('Frankfurt (Oder)')
    )
    await expect(AddOrsCyaPage.coordinatesRow).toHaveText(
      expect.stringContaining(TRIMMED_COORDINATES)
    )
    await saveChangedSite()

    const saved = await savedSite(siteIds.punctuatedTown)
    expect(saved.townOrCity).toBe('Frankfurt (Oder)')
    expect(saved.coordinates).toBe(TRIMMED_COORDINATES)

    // No gate holds the operator back: the list goes on to confirmation.
    await OverseasReprocessingSitesPage.continue()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/confirm-overseas-sites')
    )
    await expect(ConfirmOverseasSitesPage.pageHeading).toBeDisplayed()
  })

  it('RA-917: refuses a town or city with no letter, and accepts ’s-Hertogenbosch', async () => {
    await openApplicationSites()

    await OverseasReprocessingSitesPage.addNewOrsButton.waitForDisplayed()
    await OverseasReprocessingSitesPage.addNewOrsButton.click()
    await AddOrsSiteNamePage.enterSiteName('RA-917 No Letters BV')
    await AddOrsSiteNamePage.continue()
    await AddOrsSiteLocationPage.enterLocation({
      addressLine1: 'Havenweg 1',
      townOrCity: '123',
      country: 'Netherlands',
      coordinates: '51.6978, 5.3037'
    })
    await AddOrsSiteLocationPage.continue()
    await expect(browser).toHaveUrl(expect.stringContaining('/site-location'))
    await expect(AddOrsSiteLocationPage.errorSummary).toHaveText(
      expect.stringContaining('Town or city must include at least one letter')
    )

    await browser.url(listUrl())
    await addOverseasSiteViaWizard({
      siteName: 'RA-917 Den Bosch BV',
      addressLine1: 'Havenweg 1',
      townOrCity: '’s-Hertogenbosch',
      country: 'Netherlands',
      coordinates: '51.6978, 5.3037',
      contactName: 'Daan de Vries',
      contactEmail: 'daan.devries@example.com',
      operationCode: 'R5',
      repatriatedLoadsDescription: 'Rejected loads are returned within 30 days.'
    })

    const added = (await getOverseasSites(organisationId, applicationId)).find(
      (site) => site.siteName === 'RA-917 Den Bosch BV'
    )
    expect(added.townOrCity).toBe('’s-Hertogenbosch')
    await expect(
      OverseasReprocessingSitesPage.incompleteTags
    ).toBeElementsArrayOfSize(0)
  })
})
