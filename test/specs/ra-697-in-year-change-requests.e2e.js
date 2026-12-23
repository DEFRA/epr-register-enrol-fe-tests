import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import ChangeRequestsPage from 'page-objects/change-requests.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import {
  DOCKER_ONLY_TAG,
  skipDockerOnlyOnDeployedEnvironment
} from '../helpers/docker-only.js'
import { readSeededYear } from '../helpers/seeded-year.js'
import { STATUS_TAG_CLASSES } from '../helpers/status-tags.js'
import {
  ORGANISATION_NAME,
  MATERIAL,
  MANAGE_PATH,
  INTERIM,
  CHANGE_ITEMS,
  REPROCESSOR_CHANGE_ITEMS,
  REPROCESSOR_CAPTION_MATERIAL,
  REPROCESSOR_MANAGE_PATH,
  reprocessorAccreditationNumber,
  reprocessorRegistrationNumber
} from '../fixtures/manage-exporter-org.js'
import {
  ORGANISATION_NAME as EMPTY_ORGANISATION_NAME,
  MATERIAL as EMPTY_MATERIAL,
  MANAGE_PATH as EMPTY_MANAGE_PATH,
  accreditationNumber as emptyAccreditationNumber
} from '../fixtures/no-change-requests-org.js'
import {
  ORGANISATION_NAME as REGISTRATION_ONLY_ORGANISATION_NAME,
  MATERIAL as REGISTRATION_ONLY_MATERIAL,
  MANAGE_PATH as REGISTRATION_ONLY_MANAGE_PATH,
  CHANGE_ITEMS as REGISTRATION_ONLY_CHANGE_ITEMS,
  REGISTERED_ORS as REGISTRATION_ONLY_ORS,
  PORTO_INTERIM_SITES,
  registrationNumber as registrationOnlyRegistrationNumber
} from '../fixtures/registration-only-org.js'
import {
  SUBMITTER_NAME,
  requestIdOf,
  submissionReferenceOf
} from '../fixtures/change-request-seed.js'

/**
 * RA-697: an operator views the in-year change requests on its current
 * accreditation - the dashboard's "In-year change requests" section on
 * "Manage registration and accreditation", the list behind it at
 * {manage page}/change-requests (sorted most urgent first, 10 a page,
 * filtered by status, type and submission reference) and each item's read-only detail page. The
 * operator test page stands in for Re/Ex's material page as the way in.
 *
 * Runs against the backend's dev seed only (DevExporterAccreditationSeedService
 * and DevChangeRequestSeedService, on in this stack via
 * DevSeedData__ManageExporterEnabled and FeatureFlags__InYearChangesEnabled,
 * with IN_YEAR_CHANGES_ENABLED on the frontend), for the calendar year the
 * stack started in:
 *   - org 50018's Plastic exporter (test/fixtures/manage-exporter-org.js,
 *     shared read-only with RA-425): 15 items over 13 requests, in all 8
 *     statuses and all 4 types, so the list runs to two pages, including
 *     one registration-only ORS update (no accreditation) on Dragon;
 *   - org 50018's Glass reprocessor: 3 tonnage band upgrades;
 *   - org 50020 (test/fixtures/no-change-requests-org.js): an exporter with
 *     no change requests, for the empty states;
 *   - org 50021 (test/fixtures/registration-only-org.js): an exporter with an
 *     Approved registration and no accreditation, whose dashboard shows the
 *     registration only, and five registration-only ORS updates, each with
 *     its read-only detail page.
 * Nothing here writes, and every check is scoped to the seeded item ids (the
 * rows' test ids end with them): mongo is not reset between runs, so a
 * failure here that names an unknown id means something wrote to these orgs.
 *
 * Not covered here: filters kept across pages. No seeded status or type has
 * more than 10 items, so a filtered list never paginates; the frontend's
 * route tests cover the pagination links keeping the filters.
 * Docker-only because deployed environments have no such seed.
 */

const LIST_PATH = `${MANAGE_PATH}/change-requests`
const REPROCESSOR_LIST_PATH = `${REPROCESSOR_MANAGE_PATH}/change-requests`
const EMPTY_LIST_PATH = `${EMPTY_MANAGE_PATH}/change-requests`
const REGISTRATION_ONLY_LIST_PATH = `${REGISTRATION_ONLY_MANAGE_PATH}/change-requests`

const urlEndingWith = (path) =>
  expect.stringMatching(new RegExp(`${path.replaceAll('/', '\\/')}(\\?.*)?$`))

const ids = (items, year) => items.map((item) => item.itemId(year))

// The exporter's items as the list orders them: most urgent status first,
// then most recently submitted (the In progress draft by last updated).
const {
  rotterdamUpdateQueried,
  dragonNewInProgress,
  bharatUpdateSubmitted,
  berlinUpdateUpdated,
  tonnageDulyMade,
  tonnageGranted,
  rotterdamUpdateGranted,
  bharatUpdateGranted,
  dragonUpdateRefusedRegistrationOnly,
  tonnageRefused,
  berlinUpdateRefused,
  berlinWithdrawalRefused,
  dragonNewRefused,
  rotterdamUpdateWithdrawn,
  dragonNewWithdrawn
} = CHANGE_ITEMS
// Rotterdam precedes Bharat: the sort (status, then sent) is stable, so one
// request's items keep the request's sites order (the seed writes 001, 002).
const FIRST_PAGE = [
  rotterdamUpdateQueried,
  dragonNewInProgress,
  bharatUpdateSubmitted,
  berlinUpdateUpdated,
  tonnageDulyMade,
  tonnageGranted,
  rotterdamUpdateGranted,
  bharatUpdateGranted,
  dragonUpdateRefusedRegistrationOnly,
  tonnageRefused
]
const SECOND_PAGE = [
  berlinUpdateRefused,
  berlinWithdrawalRefused,
  dragonNewRefused,
  rotterdamUpdateWithdrawn,
  dragonNewWithdrawn
]

// Org 50021 has one item in each status.
const registrationOnlyItem = (status) =>
  REGISTRATION_ONLY_CHANGE_ITEMS.find((item) => item.status === status)
const registrationOnlyPortoSubmitted = registrationOnlyItem('Submitted')
const registrationOnlyJakartaGranted = registrationOnlyItem('Granted')

// The query string a filter change or pagination link should land on, in
// the order the page writes it, and then the page fully loaded.
async function waitForListQuery(path, search) {
  let last
  await ChangeRequestsPage.waitUntilLoadedAt((url) => {
    last = url
    const { pathname, search: actual } = new URL(url)
    return pathname === path && actual === search
  }, `Did not reach ${path}${search}`).catch((error) => {
    throw new Error(`${error.message} (last at ${last})`)
  })
}

async function expectRows(items, year) {
  expect(await ChangeRequestsPage.rowItemIds()).toEqual(ids(items, year))
  for (const item of items) {
    await expect(ChangeRequestsPage.status(item.itemId(year))).toHaveText(
      item.status
    )
    if (STATUS_TAG_CLASSES[item.status]) {
      await expect(
        ChangeRequestsPage.status(item.itemId(year))
      ).toHaveElementClass(STATUS_TAG_CLASSES[item.status])
    }
    await expect(ChangeRequestsPage.type(item.itemId(year))).toHaveText(
      item.type
    )
    // RA-875: a draft's rows Continue it, and a submission still to pay for
    // has View and pay. The seed records no payments, but only the Glass
    // reprocessor's Submitted tonnage band upgrade (RA-497: charged) is owed:
    // the exporter's charged requests are refused, withdrawn, granted or duly
    // made.
    await expect(ChangeRequestsPage.viewLink(item.itemId(year))).toHaveText(
      expect.stringMatching(
        item.status === 'Draft'
          ? /^Continue/
          : item.owed
            ? /^View and pay/
            : /^View(?! and pay)/
      )
    )
    // RA-497: a tonnage band upgrade shows its charge, owed or not.
    if (item.charge) {
      await expect(ChangeRequestsPage.charge(item.itemId(year))).toHaveText(
        item.charge
      )
    }
  }
}

async function expectSelectedFilters(
  status,
  type,
  reference = 'Select reference'
) {
  expect(
    await ChangeRequestsPage.selectedFilterText(ChangeRequestsPage.statusFilter)
  ).toBe(status)
  expect(
    await ChangeRequestsPage.selectedFilterText(ChangeRequestsPage.typeFilter)
  ).toBe(type)
  expect(
    await ChangeRequestsPage.selectedFilterText(
      ChangeRequestsPage.referenceFilter
    )
  ).toBe(reference)
}

// RA-875: the exporter's submitted requests, newest submitted first, each by
// one of its items; the draft (request 11) has no reference yet.
const SUBMISSIONS_NEWEST_FIRST = [
  dragonUpdateRefusedRegistrationOnly,
  tonnageDulyMade,
  berlinUpdateUpdated,
  rotterdamUpdateQueried,
  tonnageRefused,
  rotterdamUpdateWithdrawn,
  berlinUpdateRefused,
  berlinWithdrawalRefused,
  dragonNewWithdrawn,
  tonnageGranted,
  dragonNewRefused,
  rotterdamUpdateGranted
]

const CHARGE = /^£[\d,]+\.\d{2}$/

const REGISTERED_ONLY_TYPES = new Set([
  'New registered ORS',
  'Update registered ORS'
])

async function expectRequestDetails(
  item,
  year,
  { submitted = true, queried = false } = {}
) {
  const detail = ChangeRequestDetailPage
  await expect(detail.requestType).toHaveText(item.type)
  if (submitted) {
    await expect(detail.requestSent).toHaveText(item.sent(year))
    await expect(detail.requestSubmittedBy).toHaveText(SUBMITTER_NAME)
    await expect(detail.requestReference).toHaveText(item.reference(year))
  } else {
    await expect(detail.requestSent).toHaveText('Not submitted')
    await expect(detail.requestSubmittedBy).toHaveText('Not submitted')
    await expect(detail.requestReference).toHaveText('Not applicable')
  }
  // RA-667: a registered-only ORS has no validity dates, so no rows for them.
  if (REGISTERED_ONLY_TYPES.has(item.type)) {
    await expect(detail.requestValidFrom).not.toBeExisting()
    await expect(detail.requestValidTo).not.toBeExisting()
  } else {
    await expect(detail.requestValidFrom).toHaveText(
      item.validFrom?.(year) ?? 'Not applicable'
    )
    await expect(detail.requestValidTo).toHaveText(
      item.validTo?.(year) ?? 'Not applicable'
    )
  }
  // Read-only: nothing on the page changes the request. A queried item (RA-698)
  // is the exception: it offers Change links (Upload for BES evidence) on the
  // fields the query leaves open, a Change link on each interim site and Save
  // and continue, so the operator can answer. Answering is covered by
  // test/serial-specs/ra-698-in-year-query-response.e2e.js. RA-935: the
  // Basel codes, which the approved ORS holds none of, are open too.
  if (queried) {
    expect(await detail.rowIdsWithActions()).toEqual([
      'site-name',
      'location',
      'contact-name',
      'contact-email',
      'contact-phone',
      'basel-codes',
      'repatriated-loads',
      'bes-evidence'
    ])
    await expect(detail.interimChangeLinks).toBeElementsArrayOfSize(2)
    await expect(detail.saveAndContinueButton).toBeDisplayed()
  } else {
    await expect(detail.actions).toBeElementsArrayOfSize(0)
  }
}

describe(`RA-697: view in-year change requests ${DOCKER_ONLY_TAG}`, () => {
  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  // Set by the first beforeEach, from the exporter's manage page caption; the
  // seed gives the reprocessor and org 50020 the same year.
  let year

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
    if (!year) {
      year = await readSeededYear({
        managePath: MANAGE_PATH,
        organisationName: ORGANISATION_NAME,
        material: MATERIAL
      })
    }
  })

  afterEach(async () => {
    await LoginPage.signOut()
  })

  describe('Plastic exporter dashboard', () => {
    // RA-875: the seed records no payments, but its only submissions with a
    // charge are of refused or withdrawn ORSs and (RA-497) granted, refused
    // or duly made tonnage band upgrades, so none is owed: the rows are
    // Dragon's draft and Rotterdam's queried update.
    it('lists the draft and the queried ORS to act on, and links to all in-year change applications', async () => {
      await OperatorPage.open()
      await OperatorPage.navigateToManageExporter()

      const managePage = ManageRegistrationAccreditationPage
      await expect(managePage.changeRequestsHeading).toHaveText(
        'In-year change applications'
      )
      const queried = `query-${rotterdamUpdateQueried.itemId(year)}`
      expect(await managePage.changeRequestsRowKeys()).toEqual([
        'draft',
        queried
      ])

      await expect(managePage.changeRequestsApplication('draft')).toHaveText(
        'Not submitted'
      )
      await expect(managePage.changeRequestsType('draft')).toHaveText(
        'Overseas reprocessing sites'
      )
      await expect(managePage.changeRequestsCharge('draft')).toHaveText(
        expect.stringMatching(/^£[\d,]+\.\d{2}$/)
      )
      await expect(managePage.changeRequestsStatus('draft')).toHaveText('Draft')
      await expect(managePage.changeRequestsAction('draft')).toHaveText(
        'Continue'
      )
      await expect(managePage.changeRequestsAction('draft')).toHaveAttribute(
        'href',
        `${MANAGE_PATH}/change-application`
      )

      await expect(managePage.changeRequestsApplication(queried)).toHaveText(
        expect.stringContaining(`(${rotterdamUpdateQueried.orsId})`)
      )
      await expect(managePage.changeRequestsType(queried)).toHaveText(
        'Update approved ORS'
      )
      await expect(managePage.changeRequestsCharge(queried)).toHaveText('-')
      await expect(managePage.changeRequestsStatus(queried)).toHaveText(
        'Queried'
      )
      await expect(managePage.changeRequestsStatus(queried)).toHaveElementClass(
        STATUS_TAG_CLASSES.Queried
      )
      await expect(managePage.changeRequestsAction(queried)).toHaveAttribute(
        'href',
        `${LIST_PATH}/${rotterdamUpdateQueried.itemId(year)}`
      )
      await expect(managePage.viewChangeRequestsLink).toHaveText(
        'View all in-year change applications'
      )

      // View opens the queried item's query details.
      await managePage.clickAndWaitForNextPage(
        managePage.changeRequestsAction(queried)
      )

      expect(new URL(await browser.getUrl()).pathname).toBe(
        `${LIST_PATH}/${rotterdamUpdateQueried.itemId(year)}`
      )
      await expect(ChangeRequestDetailPage.queryRaisedBanner).toBeDisplayed()

      await managePage.open(MANAGE_PATH)
      await managePage.clickAndWaitForNextPage(
        managePage.viewChangeRequestsLink
      )

      await waitForListQuery(LIST_PATH, '')
      await expect(ChangeRequestsPage.pageHeading).toHaveText(
        'In-year change applications'
      )
    })

    it('lists every approved ORS update, final ones too, filtered by type', async () => {
      await ChangeRequestsPage.open(`${LIST_PATH}?type=update-approved-ors`)

      await waitForListQuery(LIST_PATH, '?type=update-approved-ors')
      await expectSelectedFilters('Select status', 'Update approved ORS')
      // Every approved ORS's update, final ones too. Dragon's registration-only
      // update is a registered ORS's, so it has its own type (RA-659).
      await expectRows(
        [
          rotterdamUpdateQueried,
          bharatUpdateSubmitted,
          berlinUpdateUpdated,
          rotterdamUpdateGranted,
          bharatUpdateGranted,
          berlinUpdateRefused,
          rotterdamUpdateWithdrawn
        ],
        year
      )
      await expect(ChangeRequestsPage.countLine).toHaveText('Showing 1-7 of 7')
      await expect(ChangeRequestsPage.pagination).not.toBeExisting()
    })
  })

  describe('Plastic exporter list', () => {
    it('orders the items by status, then most recent, 10 a page', async () => {
      await ChangeRequestsPage.open(LIST_PATH)

      await expect(ChangeRequestsPage.pageHeading).toHaveText(
        'In-year change applications'
      )
      await expect(ChangeRequestsPage.pageCaption).toHaveText(
        `${ORGANISATION_NAME} (${year}, ${MATERIAL})`
      )
      await expectSelectedFilters('Select status', 'Select type')
      await expect(ChangeRequestsPage.countLine).toHaveText(
        'Showing 1-10 of 15'
      )
      await expectRows(FIRST_PAGE, year)
      await expect(ChangeRequestsPage.currentPageNumber).toHaveText('1')
      await expect(ChangeRequestsPage.previousPageLink).not.toBeExisting()

      // An ORS row shows its ORS ID (Figma 800:37654), site name and
      // address; a tonnage row has no site.
      const queriedId = rotterdamUpdateQueried.itemId(year)
      await expect(ChangeRequestsPage.orsId(queriedId)).toHaveText(
        rotterdamUpdateQueried.orsId
      )
      await expect(ChangeRequestsPage.siteName(queriedId)).toHaveText(
        'Rotterdam Recycling BV'
      )
      await expect(ChangeRequestsPage.siteAddress(queriedId)).toHaveText(
        'Industrieweg 44, Netherlands'
      )
      // A registration-only row finds its site by ORS id, as its site id is
      // the ORS id's integer value, not the accreditation's.
      await expect(
        ChangeRequestsPage.siteAddress(
          dragonUpdateRefusedRegistrationOnly.itemId(year)
        )
      ).toHaveText('8 Harbour Avenue, Vietnam')
      // RA-497: a tonnage band upgrade's Requested change is its band.
      await expect(
        ChangeRequestsPage.requestedBand(tonnageDulyMade.itemId(year))
      ).toHaveText(tonnageDulyMade.band)
      // RA-875: each chargeable item (adding an ORS to the accreditation)
      // shows its charge; an update has none. RA-497: a tonnage band upgrade
      // is charged the band fee difference plus the admin fee.
      await expect(
        ChangeRequestsPage.charge(dragonNewInProgress.itemId(year))
      ).toHaveText(expect.stringMatching(CHARGE))
      await expect(ChangeRequestsPage.charge(queriedId)).toHaveText('-')
      await expect(
        ChangeRequestsPage.charge(tonnageDulyMade.itemId(year))
      ).toHaveText(tonnageDulyMade.charge)
      await expect(ChangeRequestsPage.viewLink(queriedId)).toHaveAttribute(
        'href',
        urlEndingWith(`${LIST_PATH}/${queriedId}`)
      )
      // RA-875: the draft's row goes back to the draft submission page.
      await expect(
        ChangeRequestsPage.viewLink(dragonNewInProgress.itemId(year))
      ).toHaveAttribute(
        'href',
        urlEndingWith(`${MANAGE_PATH}/change-application`)
      )
      await expect(ChangeRequestsPage.backLink).toHaveAttribute(
        'href',
        urlEndingWith(MANAGE_PATH)
      )
      // RA-497: home is the manage page.
      await expect(ChangeRequestsPage.returnToHomeLink).toHaveText(
        'Return to home'
      )
      await expect(ChangeRequestsPage.returnToHomeLink).toHaveAttribute(
        'href',
        urlEndingWith(MANAGE_PATH)
      )

      await ChangeRequestsPage.clickAndWaitForNextPage(
        ChangeRequestsPage.nextPageLink
      )

      await waitForListQuery(LIST_PATH, '?page=2')
      await expect(ChangeRequestsPage.countLine).toHaveText(
        'Showing 11-15 of 15'
      )
      await expectRows(SECOND_PAGE, year)
      await expect(ChangeRequestsPage.currentPageNumber).toHaveText('2')
      await expect(ChangeRequestsPage.nextPageLink).not.toBeExisting()

      await ChangeRequestsPage.clickAndWaitForNextPage(
        ChangeRequestsPage.previousPageLink
      )

      await waitForListQuery(LIST_PATH, '?page=1')
      await expectRows(FIRST_PAGE, year)
    })

    it('filters by status, then by status and type together, then by type', async () => {
      await ChangeRequestsPage.open(LIST_PATH)

      // The form has no Apply button: choosing an option submits it.
      await ChangeRequestsPage.statusFilter.selectByVisibleText('Granted')

      await waitForListQuery(LIST_PATH, '?status=Approved')
      await expectSelectedFilters('Granted', 'Select type')
      await expectRows(
        [tonnageGranted, rotterdamUpdateGranted, bharatUpdateGranted],
        year
      )
      await expect(ChangeRequestsPage.countLine).toHaveText('Showing 1-3 of 3')
      await expect(ChangeRequestsPage.pagination).not.toBeExisting()

      await ChangeRequestsPage.typeFilter.selectByVisibleText(
        'Update approved ORS'
      )

      await waitForListQuery(
        LIST_PATH,
        '?status=Approved&type=update-approved-ors'
      )
      await expectSelectedFilters('Granted', 'Update approved ORS')
      await expectRows([rotterdamUpdateGranted, bharatUpdateGranted], year)
      await expect(ChangeRequestsPage.countLine).toHaveText('Showing 1-2 of 2')

      // Back to the placeholder drops the status from the query.
      await ChangeRequestsPage.statusFilter.selectByVisibleText('Select status')

      await waitForListQuery(LIST_PATH, '?type=update-approved-ors')
      await ChangeRequestsPage.typeFilter.selectByVisibleText('Upgrade tonnage')

      await waitForListQuery(LIST_PATH, '?type=upgrade-tonnage-band')
      await expectSelectedFilters('Select status', 'Upgrade tonnage')
      await expectRows([tonnageDulyMade, tonnageGranted, tonnageRefused], year)
      await expect(ChangeRequestsPage.countLine).toHaveText('Showing 1-3 of 3')
    })

    it('filters by submission reference, newest submission first, together with status', async () => {
      await ChangeRequestsPage.open(LIST_PATH)

      expect(
        await ChangeRequestsPage.filterOptionTexts(
          ChangeRequestsPage.referenceFilter
        )
      ).toEqual([
        'Select reference',
        ...SUBMISSIONS_NEWEST_FIRST.map((item) =>
          submissionReferenceOf(item, year)
        )
      ])

      const reference = submissionReferenceOf(rotterdamUpdateQueried, year)
      await ChangeRequestsPage.referenceFilter.selectByVisibleText(reference)

      await waitForListQuery(LIST_PATH, `?reference=${reference}`)
      await expectSelectedFilters('Select status', 'Select type', reference)
      await expectRows([rotterdamUpdateQueried, bharatUpdateSubmitted], year)
      await expect(ChangeRequestsPage.countLine).toHaveText('Showing 1-2 of 2')

      await ChangeRequestsPage.statusFilter.selectByVisibleText('Submitted')

      await waitForListQuery(
        LIST_PATH,
        `?status=Submitted&reference=${reference}`
      )
      await expectSelectedFilters('Submitted', 'Select type', reference)
      await expectRows([bharatUpdateSubmitted], year)
    })

    it('ignores a reference that is not one of the submissions', async () => {
      await ChangeRequestsPage.open(`${LIST_PATH}?reference=CR00000000A999`)

      await expectSelectedFilters('Select status', 'Select type')
      await expect(ChangeRequestsPage.countLine).toHaveText(
        'Showing 1-10 of 15'
      )
      await expectRows(FIRST_PAGE, year)
    })

    it('starts a filtered list on its first page', async () => {
      await ChangeRequestsPage.open(`${LIST_PATH}?page=2`)
      await expectRows(SECOND_PAGE, year)

      await ChangeRequestsPage.statusFilter.selectByVisibleText('Withdrawn')

      await waitForListQuery(LIST_PATH, '?status=Withdrawn')
      await expectRows([rotterdamUpdateWithdrawn, dragonNewWithdrawn], year)
      await expect(ChangeRequestsPage.countLine).toHaveText('Showing 1-2 of 2')
    })

    it('clears the filters back to the whole list', async () => {
      const reference = submissionReferenceOf(rotterdamUpdateGranted, year)
      await ChangeRequestsPage.open(
        `${LIST_PATH}?status=Approved&type=update-approved-ors&reference=${reference}`
      )
      await expectRows([rotterdamUpdateGranted, bharatUpdateGranted], year)

      await ChangeRequestsPage.clickAndWaitForNextPage(
        ChangeRequestsPage.clearFiltersLink
      )

      await waitForListQuery(LIST_PATH, '')
      await expectSelectedFilters('Select status', 'Select type')
      await expect(ChangeRequestsPage.countLine).toHaveText(
        'Showing 1-10 of 15'
      )
      await expectRows(FIRST_PAGE, year)
    })

    it('says so when no item matches the filters', async () => {
      await ChangeRequestsPage.open(LIST_PATH)
      await ChangeRequestsPage.statusFilter.selectByVisibleText('Queried')
      await waitForListQuery(LIST_PATH, '?status=Queried')
      await expectRows([rotterdamUpdateQueried], year)

      await ChangeRequestsPage.typeFilter.selectByVisibleText('Upgrade tonnage')

      await waitForListQuery(
        LIST_PATH,
        '?status=Queried&type=upgrade-tonnage-band'
      )
      await expectSelectedFilters('Queried', 'Upgrade tonnage')
      await expect(ChangeRequestsPage.noResultsTitle).toHaveText(
        'There are no matching results'
      )
      await expect(ChangeRequestsPage.noResultsBody).toHaveText(
        'Improve your search results by removing one or more of your selected filters.'
      )
      await expect(ChangeRequestsPage.table).not.toBeExisting()
      await expect(ChangeRequestsPage.countLine).not.toBeExisting()
      await expect(ChangeRequestsPage.pagination).not.toBeExisting()
      await expect(ChangeRequestsPage.clearFiltersLink).toBeDisplayed()
    })
  })

  describe('Plastic exporter detail pages', () => {
    it('shows a queried ORS update, opened from the list, read-only', async () => {
      const item = rotterdamUpdateQueried
      const itemId = item.itemId(year)
      await ChangeRequestsPage.open(LIST_PATH)

      await ChangeRequestsPage.clickAndWaitForNextPage(
        ChangeRequestsPage.viewLink(itemId)
      )

      expect(new URL(await browser.getUrl()).pathname).toBe(
        `${LIST_PATH}/${itemId}`
      )
      const detail = ChangeRequestDetailPage
      await expect(detail.pageCaption).toHaveText(
        `${ORGANISATION_NAME} (${year}, ${MATERIAL})`
      )
      await expect(detail.pageHeading).toHaveText(
        `Rotterdam Recycling BV (${item.orsId})`
      )
      await expect(detail.queryRaisedBanner).toHaveText(
        expect.stringContaining(
          'A query has been raised on this application for change.'
        )
      )

      await expect(detail.headerLocation).toHaveText(
        'Industrieweg 44, Port, Netherlands'
      )
      await expect(detail.headerSiteId).toHaveText(item.orsId)
      await expect(detail.statusTag).toHaveText('Queried')
      await expect(detail.statusTag).toHaveElementClass(
        STATUS_TAG_CLASSES.Queried
      )
      // The date the request was started.
      await expect(detail.headerDateAdded).toHaveText(item.sent(year))
      await expect(detail.headerBesExpiry).toHaveText('Not applicable')

      await expect(detail.rowValue('site-name')).toHaveText(
        'Rotterdam Recycling BV'
      )
      await expect(detail.rowValue('location')).toHaveText(
        'Industrieweg 44, Port, Netherlands'
      )
      await expect(detail.rowValue('recycling-operation')).toHaveText('R3')
      await expect(detail.rowValue('bes-evidence')).toHaveText('Not provided')
      // Coordinates aren't on the design's site details.
      await expect(detail.rowValue('coordinates')).not.toBeExisting()

      // Only the ORS's current interim sites: Old Depot was removed. A queried item also offers a Change link on each (RA-698), so match the summary text.
      await expect(detail.interimSitesHeading).toHaveText('Interim sites (2)')
      await expect(detail.interimSiteRows).toBeElementsArrayOfSize(2)
      await expect(detail.interimSite(INTERIM.calais)).toHaveText(
        expect.stringContaining('Calais Storage SARL, France, R13')
      )
      await expect(detail.interimSite(INTERIM.antwerpForRotterdam)).toHaveText(
        expect.stringContaining('Antwerp Transfer Hub, Belgium, R3, R13')
      )
      await expect(detail.interimSite(INTERIM.oldDepot)).not.toBeExisting()

      await expectRequestDetails(item, year, { queried: true })
      await expect(detail.backLink).toHaveAttribute(
        'href',
        urlEndingWith(LIST_PATH)
      )
    })

    it("shows a granted ORS update's validity to the end of the year", async () => {
      const item = rotterdamUpdateGranted
      await ChangeRequestDetailPage.open(`${LIST_PATH}/${item.itemId(year)}`)

      const detail = ChangeRequestDetailPage
      await expect(detail.pageHeading).toHaveText(
        `Rotterdam Recycling BV (${item.orsId})`
      )
      await expect(detail.statusTag).toHaveText('Granted')
      await expect(detail.queryRaisedBanner).not.toBeExisting()
      await expectRequestDetails(item, year)
    })

    it("shows a withdrawn ORS update's validity to its withdrawal", async () => {
      const item = rotterdamUpdateWithdrawn
      await ChangeRequestDetailPage.open(`${LIST_PATH}/${item.itemId(year)}`)

      await expect(ChangeRequestDetailPage.statusTag).toHaveText('Withdrawn')
      await expectRequestDetails(item, year)
    })

    it('shows the draft New ORS accreditation as not yet submitted', async () => {
      const item = dragonNewInProgress
      await ChangeRequestDetailPage.open(`${LIST_PATH}/${item.itemId(year)}`)

      const detail = ChangeRequestDetailPage
      await expect(detail.pageHeading).toHaveText(
        `Dragon Recyclers (${item.orsId})`
      )
      await expect(detail.headerSiteId).toHaveText(item.orsId)
      await expect(detail.headerLocation).toHaveText(
        '8 Harbour Avenue, Port, Vietnam'
      )
      await expect(detail.statusTag).toHaveText('Draft')
      await expectRequestDetails(item, year, { submitted: false })
    })

    // RA-697 task 014: a registration-only request on an accredited exporter.
    it('shows the registration-only ORS update on Dragon, opened from the list', async () => {
      const item = dragonUpdateRefusedRegistrationOnly
      const itemId = item.itemId(year)
      await ChangeRequestsPage.open(LIST_PATH)

      await ChangeRequestsPage.clickAndWaitForNextPage(
        ChangeRequestsPage.viewLink(itemId)
      )

      expect(new URL(await browser.getUrl()).pathname).toBe(
        `${LIST_PATH}/${itemId}`
      )
      const detail = ChangeRequestDetailPage
      await expect(detail.pageCaption).toHaveText(
        `${ORGANISATION_NAME} (${year}, ${MATERIAL})`
      )
      await expect(detail.pageHeading).toHaveText(
        `Dragon Recyclers (${item.orsId})`
      )
      await expect(detail.headerSiteId).toHaveText(item.orsId)
      await expect(detail.headerLocation).toHaveText(
        '8 Harbour Avenue, Port, Vietnam'
      )
      await expect(detail.statusTag).toHaveText('Refused')
      await expectRequestDetails(item, year)
    })

    it('shows a duly made tonnage band upgrade, opened from the list, read-only', async () => {
      const item = tonnageDulyMade
      await ChangeRequestsPage.open(`${LIST_PATH}?type=upgrade-tonnage-band`)

      await ChangeRequestsPage.clickAndWaitForNextPage(
        ChangeRequestsPage.viewLink(item.itemId(year))
      )

      const detail = ChangeRequestDetailPage
      await expect(detail.pageHeading).toHaveText('Upgrade tonnage')
      await expect(detail.statusTag).toHaveText('Duly made')
      await expect(detail.requestedBandLabel).toHaveText('New tonnage band')
      await expect(detail.requestedBand).toHaveText(item.band)
      // No site: no site header, site details or interim sites.
      await expect(detail.headerSiteId).not.toBeExisting()
      await expect(detail.siteSummary).not.toBeExisting()
      await expect(detail.interimSitesHeading).not.toBeExisting()
      await expect(detail.queryRaisedBanner).not.toBeExisting()
      await expectRequestDetails(item, year)
      await expect(detail.backLink).toHaveAttribute(
        'href',
        urlEndingWith(LIST_PATH)
      )
    })

    it("shows a granted tonnage band upgrade's band and validity", async () => {
      const item = tonnageGranted
      await ChangeRequestDetailPage.open(`${LIST_PATH}/${item.itemId(year)}`)

      await expect(ChangeRequestDetailPage.statusTag).toHaveText('Granted')
      await expect(ChangeRequestDetailPage.requestedBand).toHaveText(item.band)
      await expectRequestDetails(item, year)
    })
  })

  describe('Glass reprocessor', () => {
    const {
      tonnageSubmitted,
      tonnageGranted: granted,
      tonnageRefused: refused
    } = REPROCESSOR_CHANGE_ITEMS

    it('opens from the operator page, with its active tonnage band upgrade on the dashboard', async () => {
      await OperatorPage.open()
      await OperatorPage.navigateToManageReprocessor()

      await expect(browser).toHaveUrl(urlEndingWith(REPROCESSOR_MANAGE_PATH))
      const managePage = ManageRegistrationAccreditationPage
      await expect(managePage.pageCaption).toHaveText(
        `${ORGANISATION_NAME} (${year}, ${REPROCESSOR_CAPTION_MATERIAL})`
      )
      await expect(managePage.applicationStatusTag).toHaveText('Granted')
      await expect(managePage.accreditationNumber).toHaveText(
        reprocessorAccreditationNumber(year)
      )
      await expect(managePage.registrationNumber).toHaveText(
        reprocessorRegistrationNumber(year)
      )
      // A reprocessor has no overseas sites to manage.
      await expect(managePage.manageOverseasSitesCard).not.toBeExisting()

      // RA-875: its one row is its submitted tonnage band upgrade, still to
      // pay for (RA-497: charged), whose View and pay goes to its in-year
      // change application.
      const requestId = requestIdOf(tonnageSubmitted, year)
      const submission = `submission-${requestId}`
      expect(await managePage.changeRequestsRowKeys()).toEqual([submission])
      await expect(managePage.changeRequestsApplication(submission)).toHaveText(
        submissionReferenceOf(tonnageSubmitted, year)
      )
      await expect(managePage.changeRequestsType(submission)).toHaveText(
        'Upgrade tonnage'
      )
      await expect(managePage.changeRequestsCharge(submission)).toHaveText(
        tonnageSubmitted.charge
      )
      await expect(managePage.changeRequestsStatus(submission)).toHaveText(
        'Submitted'
      )
      await expect(managePage.changeRequestsAction(submission)).toHaveText(
        expect.stringMatching(/^View and pay/)
      )
      await expect(managePage.changeRequestsAction(submission)).toHaveAttribute(
        'href',
        urlEndingWith(
          `${REPROCESSOR_MANAGE_PATH}/change-applications/${requestId}`
        )
      )
      await expect(managePage.noActiveChangeRequests).not.toBeExisting()
      await expect(managePage.viewChangeRequestsLink).toHaveAttribute(
        'href',
        urlEndingWith(REPROCESSOR_LIST_PATH)
      )
    })

    it('lists only tonnage band upgrades, and opens one read-only', async () => {
      await ChangeRequestsPage.open(REPROCESSOR_LIST_PATH)

      await expect(ChangeRequestsPage.pageHeading).toHaveText(
        'In-year change applications'
      )
      await expectRows([tonnageSubmitted, granted, refused], year)
      await expect(ChangeRequestsPage.countLine).toHaveText('Showing 1-3 of 3')
      await expect(ChangeRequestsPage.pagination).not.toBeExisting()
      await expect(
        ChangeRequestsPage.requestedBand(tonnageSubmitted.itemId(year))
      ).toHaveText(tonnageSubmitted.band)
      await expect(ChangeRequestsPage.backLink).toHaveAttribute(
        'href',
        urlEndingWith(REPROCESSOR_MANAGE_PATH)
      )

      // RA-497: the submitted upgrade is still to pay for, so its row's View
      // and pay goes to its in-year change application; its read-only details
      // are opened by URL.
      await expect(
        ChangeRequestsPage.viewLink(tonnageSubmitted.itemId(year))
      ).toHaveAttribute(
        'href',
        urlEndingWith(
          `${REPROCESSOR_MANAGE_PATH}/change-applications/${requestIdOf(tonnageSubmitted, year)}`
        )
      )
      await ChangeRequestDetailPage.open(
        `${REPROCESSOR_LIST_PATH}/${tonnageSubmitted.itemId(year)}`
      )

      const detail = ChangeRequestDetailPage
      await expect(detail.pageHeading).toHaveText('Upgrade tonnage')
      await expect(detail.statusTag).toHaveText('Submitted')
      await expect(detail.statusTag).toHaveElementClass(
        STATUS_TAG_CLASSES.Submitted
      )
      await expect(detail.requestedBandLabel).toHaveText('New tonnage band')
      await expect(detail.requestedBand).toHaveText(tonnageSubmitted.band)
      await expect(detail.queryRaisedBanner).not.toBeExisting()
      await expectRequestDetails(tonnageSubmitted, year)
      await expect(detail.backLink).toHaveAttribute(
        'href',
        urlEndingWith(REPROCESSOR_LIST_PATH)
      )
    })
  })

  describe('Exporter with no change requests', () => {
    it('opens from the operator page, with no active change applications on the dashboard', async () => {
      await OperatorPage.open()
      await OperatorPage.navigateToNoChangeRequestsOrg()

      await expect(browser).toHaveUrl(urlEndingWith(EMPTY_MANAGE_PATH))
      const managePage = ManageRegistrationAccreditationPage
      await expect(managePage.pageCaption).toHaveText(
        `${EMPTY_ORGANISATION_NAME} (${year}, ${EMPTY_MATERIAL})`
      )
      await expect(managePage.applicationStatusTag).toHaveText('Granted')
      await expect(managePage.accreditationNumber).toHaveText(
        emptyAccreditationNumber(year)
      )
      await expect(managePage.manageOverseasSitesCard).toBeDisplayed()

      await expect(managePage.changeRequestsHeading).toHaveText(
        'In-year change applications'
      )
      await expect(managePage.changeRequestsTable).not.toBeExisting()
      await expect(managePage.noActiveChangeRequests).toHaveText(
        'You currently have no applications that are ready to submit and none that have been queried.'
      )
      await expect(managePage.viewChangeRequestsLink).toHaveText(
        'View all in-year change applications'
      )

      await managePage.clickAndWaitForNextPage(
        managePage.viewChangeRequestsLink
      )

      await waitForListQuery(EMPTY_LIST_PATH, '')
      await expect(ChangeRequestsPage.pageHeading).toHaveText(
        'In-year change applications'
      )
      await expect(ChangeRequestsPage.noResultsTitle).toHaveText(
        'There are no matching results'
      )
      await expect(ChangeRequestsPage.noResultsBody).toHaveText(
        'Improve your search results by removing one or more of your selected filters.'
      )
      await expect(ChangeRequestsPage.table).not.toBeExisting()
      await expect(ChangeRequestsPage.countLine).not.toBeExisting()
      await expect(ChangeRequestsPage.pagination).not.toBeExisting()
      await expect(ChangeRequestsPage.backLink).toHaveAttribute(
        'href',
        urlEndingWith(EMPTY_MANAGE_PATH)
      )
    })
  })

  // RA-697 tasks 010 to 015: org 50021 has an Approved registration and no
  // accreditation, so each page shows the registration only. Its seeded
  // requests make some overseas sites Pending, which isn't asserted on.
  describe('Registration-only exporter', () => {
    it('follows its path from the operator page: dashboard, overseas sites, the change requests list and an ORS update with its interim sites', async () => {
      await OperatorPage.open()
      await OperatorPage.navigateToRegistrationOnlyOrg()

      // Dashboard: the registration, and no accreditation.
      await expect(browser).toHaveUrl(
        urlEndingWith(REGISTRATION_ONLY_MANAGE_PATH)
      )
      const managePage = ManageRegistrationAccreditationPage
      await expect(managePage.pageCaption).toHaveText(
        `${REGISTRATION_ONLY_ORGANISATION_NAME} (${year}, ${REGISTRATION_ONLY_MATERIAL})`
      )
      await expect(managePage.registrationStatusTag).toHaveText('Granted')
      await expect(managePage.registrationNumber).toHaveText(
        registrationOnlyRegistrationNumber(year)
      )
      await expect(managePage.applicationStatusTag).not.toBeExisting()
      await expect(managePage.accreditationNumber).not.toBeExisting()
      await expect(managePage.expiryDate).not.toBeExisting()
      await expect(managePage.manageAccreditationCard).not.toBeExisting()
      await expect(managePage.manageOverseasSitesCard).toBeDisplayed()

      // Its change requests section: ORS updates, the only type it can have.
      await expect(managePage.changeRequestsHeading).toHaveText(
        'In-year change applications'
      )
      // RA-875: a registration-only operator is never charged, so its one
      // row is its queried ORS update; its ORSs are all registered.
      const queried = registrationOnlyItem('Queried')
      const queriedKey = `query-${queried.itemId(year)}`
      expect(await managePage.changeRequestsRowKeys()).toEqual([queriedKey])
      await expect(managePage.changeRequestsApplication(queriedKey)).toHaveText(
        expect.stringContaining(`${queried.siteName} (${queried.orsId})`)
      )
      await expect(managePage.changeRequestsType(queriedKey)).toHaveText(
        'Update registered ORS'
      )
      await expect(managePage.changeRequestsStatus(queriedKey)).toHaveText(
        'Queried'
      )
      await expect(
        managePage.changeRequestsStatus(queriedKey)
      ).toHaveElementClass(STATUS_TAG_CLASSES.Queried)
      await expect(managePage.changeRequestsAction(queriedKey)).toHaveAttribute(
        'href',
        `${REGISTRATION_ONLY_LIST_PATH}/${queried.itemId(year)}`
      )

      // Overseas sites: none accredited, all four registered, and no
      // accreditation to add one to.
      await managePage.openManageOverseasSites()

      await expect(browser).toHaveUrl(
        urlEndingWith(`${REGISTRATION_ONLY_MANAGE_PATH}/overseas-sites`)
      )
      const sitesPage = ManageOverseasSitesPage
      await expect(sitesPage.pageHeading).toHaveText(
        'Manage overseas reprocessing sites'
      )
      await expect(sitesPage.pageCaption).toHaveText(
        `${REGISTRATION_ONLY_ORGANISATION_NAME} (${year}, ${REGISTRATION_ONLY_MATERIAL})`
      )
      // RA-814: an intro that does not mention accreditation, and every site
      // in the one table. RA-659: one tag per row, so a site held by an active
      // ORS update (001 Submitted, 002 Queried, 003 Duly made) shows Submitted
      // in place of Registered; 004's update was granted, so it is Registered.
      await expect(sitesPage.intro).toHaveText(
        'Add new overseas reprocessing sites, change site details and view your applications.'
      )
      await expect(sitesPage.countLine).toHaveText(
        `Showing 1-${REGISTRATION_ONLY_ORS.length} of ${REGISTRATION_ONLY_ORS.length}`
      )
      expect(await sitesPage.rowOrsIds()).toEqual(
        REGISTRATION_ONLY_ORS.map((site) => site.orsId)
      )
      const heldOrsIds = new Set(
        REGISTRATION_ONLY_CHANGE_ITEMS.filter((item) =>
          ['Submitted', 'Queried', 'Duly made'].includes(item.status)
        ).map((item) => item.orsId)
      )
      for (const site of REGISTRATION_ONLY_ORS) {
        await expect(sitesPage.siteOrsId(site.siteId)).toHaveText(site.orsId)
        await expect(sitesPage.siteName(site.siteId)).toHaveText(site.name)
        await expect(sitesPage.siteAddress(site.siteId)).toHaveText(
          site.address
        )
        // RA-876: its own status only. A registration is never charged, so
        // a held ORS's submission is paid: "View change application" to the
        // In-year change applications list.
        await expect(sitesPage.orsStatusTag(site.siteId)).toHaveText(
          'Registered'
        )
        await expect(sitesPage.payRequestLink(site.siteId)).not.toBeExisting()
        if (heldOrsIds.has(site.orsId)) {
          await expect(sitesPage.viewRequestLink(site.siteId)).toHaveAttribute(
            'href',
            expect.stringMatching(/\/change-requests(\?reference=.+)?$/)
          )
        } else {
          await expect(
            sitesPage.viewRequestLink(site.siteId)
          ).not.toBeExisting()
        }
      }
      await expect(sitesPage.anyChangeStatusTag).not.toBeExisting()
      await expect(sitesPage.anyAddToAccreditationButton).not.toBeExisting()
      await expect(sitesPage.requestsBanner).not.toBeExisting()

      await sitesPage.goBack()

      // RA-875: the section's "View all in-year change applications" link
      // opens the whole list, filtered here to the ORS updates.
      await expect(browser).toHaveUrl(
        urlEndingWith(REGISTRATION_ONLY_MANAGE_PATH)
      )
      await managePage.clickAndWaitForNextPage(
        managePage.viewChangeRequestsLink
      )

      await waitForListQuery(REGISTRATION_ONLY_LIST_PATH, '')
      await ChangeRequestsPage.typeFilter.selectByVisibleText(
        'Update registered ORS'
      )

      await waitForListQuery(
        REGISTRATION_ONLY_LIST_PATH,
        '?type=update-registered-ors'
      )
      await expectSelectedFilters('Select status', 'Update registered ORS')
      await expectRows(REGISTRATION_ONLY_CHANGE_ITEMS, year)

      // The whole list: its two types to filter by, and the status filter.
      await ChangeRequestsPage.clickAndWaitForNextPage(
        ChangeRequestsPage.clearFiltersLink
      )

      await waitForListQuery(REGISTRATION_ONLY_LIST_PATH, '')
      await expect(ChangeRequestsPage.pageCaption).toHaveText(
        `${REGISTRATION_ONLY_ORGANISATION_NAME} (${year}, ${REGISTRATION_ONLY_MATERIAL})`
      )
      expect(
        await ChangeRequestsPage.filterOptionTexts(
          ChangeRequestsPage.typeFilter
        )
      ).toEqual(['Select type', 'New registered ORS', 'Update registered ORS'])
      await expectRows(REGISTRATION_ONLY_CHANGE_ITEMS, year)
      await expect(ChangeRequestsPage.countLine).toHaveText('Showing 1-5 of 5')
      await expect(ChangeRequestsPage.pagination).not.toBeExisting()
      for (const item of REGISTRATION_ONLY_CHANGE_ITEMS) {
        await expect(ChangeRequestsPage.orsId(item.itemId(year))).toHaveText(
          item.orsId
        )
        await expect(ChangeRequestsPage.siteName(item.itemId(year))).toHaveText(
          item.siteName
        )
        await expect(
          ChangeRequestsPage.siteAddress(item.itemId(year))
        ).toHaveText(item.siteAddress)
      }
      await expect(ChangeRequestsPage.backLink).toHaveAttribute(
        'href',
        urlEndingWith(REGISTRATION_ONLY_MANAGE_PATH)
      )

      await ChangeRequestsPage.statusFilter.selectByVisibleText('Submitted')

      await waitForListQuery(REGISTRATION_ONLY_LIST_PATH, '?status=Submitted')
      await expectSelectedFilters('Submitted', 'Select type')
      await expectRows([registrationOnlyPortoSubmitted], year)
      await expect(ChangeRequestsPage.countLine).toHaveText('Showing 1-1 of 1')

      // An ORS update: the registration's ORS, with its interim sites, and
      // dates in the current year.
      const item = registrationOnlyPortoSubmitted
      const itemId = item.itemId(year)
      await ChangeRequestsPage.clickAndWaitForNextPage(
        ChangeRequestsPage.viewLink(itemId)
      )

      expect(new URL(await browser.getUrl()).pathname).toBe(
        `${REGISTRATION_ONLY_LIST_PATH}/${itemId}`
      )
      const detail = ChangeRequestDetailPage
      await expect(detail.pageCaption).toHaveText(
        `${REGISTRATION_ONLY_ORGANISATION_NAME} (${year}, ${REGISTRATION_ONLY_MATERIAL})`
      )
      await expect(detail.pageHeading).toHaveText(
        `${item.siteName} (${item.orsId})`
      )

      await expect(detail.headerLocation).toHaveText(item.detailAddress)
      await expect(detail.headerSiteId).toHaveText(item.orsId)
      await expect(detail.statusTag).toHaveText('Submitted')
      await expect(detail.statusTag).toHaveElementClass(
        STATUS_TAG_CLASSES.Submitted
      )
      await expect(detail.headerDateAdded).toHaveText(item.sent(year))
      await expect(detail.headerBesExpiry).toHaveText('Not applicable')

      await expect(detail.rowValue('site-name')).toHaveText(item.siteName)
      await expect(detail.rowValue('location')).toHaveText(item.detailAddress)
      await expect(detail.rowValue('contact-name')).toHaveText('Site Manager')
      await expect(detail.rowValue('recycling-operation')).toHaveText('R3')

      await expect(detail.interimSitesHeading).toHaveText(
        `Interim sites (${PORTO_INTERIM_SITES.length})`
      )
      await expect(detail.interimSiteRows).toBeElementsArrayOfSize(
        PORTO_INTERIM_SITES.length
      )
      for (const interimSite of PORTO_INTERIM_SITES) {
        await expect(detail.interimSite(interimSite.siteId)).toHaveText(
          interimSite.line
        )
      }

      await expectRequestDetails(item, year)
      await expect(detail.backLink).toHaveAttribute(
        'href',
        urlEndingWith(REGISTRATION_ONLY_LIST_PATH)
      )
    })

    it("shows a granted ORS update's validity to the end of the current year", async () => {
      const item = registrationOnlyJakartaGranted
      await ChangeRequestDetailPage.open(
        `${REGISTRATION_ONLY_LIST_PATH}/${item.itemId(year)}`
      )

      const detail = ChangeRequestDetailPage
      await expect(detail.pageHeading).toHaveText(
        `${item.siteName} (${item.orsId})`
      )
      await expect(detail.statusTag).toHaveText('Granted')
      await expect(detail.interimSitesHeading).toHaveText('Interim sites')
      await expect(detail.noInterimSites).toHaveText(
        'No interim sites have been added.'
      )
      await expectRequestDetails(item, year)
    })
  })
})
