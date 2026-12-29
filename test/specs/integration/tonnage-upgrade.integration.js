import { browser, expect, $ } from '@wdio/globals'
import CmWorkItemPage from 'page-objects/cm-work-item.page'

import { caseManagementFrontendUrl } from '../../config.js'
import {
  WORK_ITEM_STATES,
  approveWorkItem,
  confirmApplicantContact,
  refuseWorkItem,
  signInToCaseManagement
} from '../../helpers/case-management-journey.js'
import {
  materialsAppliedForThisRun,
  ownMaterialsThisRun
} from '../../helpers/integration-organisation/accreditation-applications.js'
import {
  dulyMakeOpenWorkItem,
  findSubmissionInCaseManagement,
  grantAccreditation,
  openAccreditation,
  payByCard
} from '../../helpers/integration-organisation/in-year-changes-journey.js'
import { SPEC_MATERIALS } from '../../helpers/integration-organisation/integration-specs.js'
import { requireSeededOrganisation } from '../../helpers/integration-organisation/index.js'
import {
  ADMIN_FEE,
  BAND_LABELS,
  bandsAbove,
  bandsAtOrBelow,
  tonnageBandCharge,
  tonnageUpgrade,
  tonnageUpgradeCharge
} from '../../helpers/integration-organisation/tonnage-upgrade-journey.js'
import { reportDetails, reportStep } from '../../helpers/report-step.js'

// RA-497 in year, on the run's seeded organisation: a tonnage band upgrade on
// a granted accreditation, for an exporter and for a reprocessor, each
// granted, and for another reprocessor, refused. Each is on a registration no
// other spec has applied for this run (materials-per-run checks it): its one
// material (SPEC_MATERIALS). A retry of this spec reuses the accreditation
// its earlier attempt was granted, and says so if that attempt left it part
// way.
//
// For each, in order, each skipping when the one before did not get as far
// as it needs:
//
//   1  grant the accreditation on Up to 500 tonnes, the lowest band (the PRN
//      tonnage task otherwise picks a band at random, and a band can only
//      go up in year, never down)
//   2  the band page offers only the higher bands, and asking for the same
//      band (by a tampered form, as the page does not offer it) is refused,
//      leaving no draft
//   3  ask for Up to 5,000 tonnes: the review and pay page charge the bands'
//      fee difference plus the £100 admin fee (£1,638.00 + £100.00 =
//      £1,738.00), paid by card on GOV.UK Pay
//   4  case management finds it by its submission reference, offers no Query
//      (before or after duly making), duly makes it (checking the payment
//      reference), grants or refuses it, and confirms the applicant has been
//      contacted
//   5  the operator sees it Granted, now on Up to 5,000 tonnes with only the
//      bands above it, or Refused, still on Up to 500 tonnes

const YEAR = Number(process.env.ACCREDITATION_YEAR || 2027)
const runId = Date.now().toString(36).slice(-5).toUpperCase()

// How this spec records its applications (accreditation-applications.js).
const SPEC = 'tonnage-upgrade'

const FROM = 'UpTo500'
const TO = 'UpTo5000'

const SCENARIOS = [
  {
    title: 'Exporter',
    wasteProcessingType: 'exporter',
    materials: SPEC_MATERIALS.tonnageExporter,
    decision: 'grant'
  },
  {
    title: 'Reprocessor',
    wasteProcessingType: 'reprocessor',
    materials: SPEC_MATERIALS.tonnageReprocessor,
    decision: 'grant'
  },
  {
    title: 'Refused reprocessor',
    wasteProcessingType: 'reprocessor',
    materials: SPEC_MATERIALS.tonnageRefusedReprocessor,
    decision: 'refuse'
  }
]

describe('Tonnage band upgrades in year on granted accreditations - test environment', function () {
  let organisation
  // Registrations this spec has chosen ("type material"), beside those
  // applied for this run.
  const chosen = new Set()

  before(function () {
    if (process.env.ENVIRONMENT !== 'test') {
      this.skip()
    }
    organisation = requireSeededOrganisation()
  })

  function skipBecause(context, reason) {
    reportDetails('Skipped', { reason })
    context.skip()
  }

  async function openWorkItem(workItemId) {
    await CmWorkItemPage.open(workItemId)
    await CmWorkItemPage.waitUntilLoaded()
  }

  // The first registration of the type on one of `materials` that no other
  // spec has applied for this run, whose accreditation is not started yet;
  // or, on a retry, the one this spec's earlier attempt was granted.
  async function chooseRegistration({ wasteProcessingType, materials }) {
    const used = materialsAppliedForThisRun(organisation.id, {
      wasteProcessingType,
      exceptSpec: SPEC
    })
    const own = ownMaterialsThisRun(organisation.id, {
      wasteProcessingType,
      spec: SPEC
    })
    const statuses = []
    for (const material of materials) {
      const key = `${wasteProcessingType} ${material}`
      if (used.has(material) || chosen.has(key)) {
        statuses.push(`${material}: used this run`)
        continue
      }
      const registration = organisation.registrations.find(
        (candidate) =>
          candidate.wasteProcessingType === wasteProcessingType &&
          candidate.material === material &&
          // Glass has two registrations, and its application a PRN tonnage
          // band for each.
          !candidate.glassRecyclingProcess
      )
      if (!registration) {
        statuses.push(`${material}: no registration`)
        continue
      }
      const status = await openAccreditation(organisation, registration, YEAR)
      statuses.push(`${material}: ${status}`)
      // Not one in progress: its PRN tonnage task may be done already, on
      // another band, which the task list then offers no way back into.
      if (status === 'NOT STARTED') {
        chosen.add(key)
        return { registration, statuses }
      }
      if (own.has(material)) {
        // A retry: this spec's earlier attempt applied for it.
        // grantAccreditation goes straight on from a granted one. Left part
        // way (submitted, or in case management), it cannot be picked up.
        if (status === 'GRANTED') {
          chosen.add(key)
          return { registration, statuses, resumed: true }
        }
        throw new Error(
          `This spec's earlier attempt applied for the ${material} ${wasteProcessingType} accreditation and left it ${status}, which a retry cannot pick up: rerun on a freshly seeded organisation`
        )
      }
    }
    throw new Error(
      `No ${wasteProcessingType} accreditation of ${materials.join(', ')} can be applied for on organisation ${organisation.orgId}: ${statuses.join('; ')}`
    )
  }

  for (const scenario of SCENARIOS) {
    const { title, decision } = scenario
    const granted = decision === 'grant'
    // What each step leaves for the next.
    const state = {}

    it(`${title}: grants its accreditation on ${BAND_LABELS[FROM]}, on a material not used this run`, async function () {
      const { registration, statuses, resumed } = await reportStep(
        `Operator: choose a ${scenario.wasteProcessingType} material not used this run (${scenario.materials.join(', ')})`,
        () => chooseRegistration(scenario)
      )
      reportDetails(`${title} registration`, {
        material: registration.material,
        registrationNumber: registration.registrationNumber,
        statuses,
        resumed: Boolean(resumed)
      })
      const result = await grantAccreditation(organisation, registration, {
        year: YEAR,
        tonnageBand: BAND_LABELS[FROM],
        spec: SPEC
      })
      reportDetails(`${title} accreditation`, result)

      const upgrade = tonnageUpgrade(organisation, registration)
      await reportStep(
        `Operator: Upgrade tonnage shows the current band, ${BAND_LABELS[FROM]}`,
        async () => {
          const path = await upgrade.followUpgradeTonnageLink()
          expect(path).toMatch(/\/upgrade-tonnage\/band$/)
          const { currentBand } = await upgrade.readBandPage()
          expect(currentBand).toBe(
            `Your current tonnage is ${BAND_LABELS[FROM]}`
          )
        }
      )
      Object.assign(state, { registration, upgrade })
    })

    it(`${title}: offers only the higher bands, and refuses the same band or a lower one`, async function () {
      if (!state.upgrade) {
        skipBecause(this, 'the accreditation was not granted')
      }
      const { upgrade } = state
      await reportStep(
        `Operator: only ${bandsAbove(FROM)
          .map((band) => BAND_LABELS[band])
          .join(' and ')} are offered`,
        async () => {
          await upgrade.followUpgradeTonnageLink()
          const { offered } = await upgrade.readBandPage()
          expect(offered).toEqual(bandsAbove(FROM))
        }
      )
      for (const band of bandsAtOrBelow(FROM)) {
        await reportStep(
          `Operator: asking for ${BAND_LABELS[band]} is refused`,
          async () => {
            await upgrade.followUpgradeTonnageLink()
            const error = await upgrade.askForBandNotOffered(band)
            reportDetails(`${BAND_LABELS[band]} refused with`, { error })
            expect(error).not.toBeNull()
            expect(error).toContain('Select a higher tonnage band')
          }
        )
      }
      await reportStep(
        'Operator: no draft was made, so Upgrade tonnage still opens the bands',
        async () => {
          const path = await upgrade.followUpgradeTonnageLink()
          expect(path).toMatch(/\/upgrade-tonnage\/band$/)
        }
      )
      state.bandsChecked = true
    })

    it(`${title}: asks for ${BAND_LABELS[TO]} and pays ${tonnageUpgradeCharge(FROM, TO)} (the fee difference and ${ADMIN_FEE} admin fee) by card`, async function () {
      if (!state.upgrade) {
        skipBecause(this, 'the accreditation was not granted')
      }
      const { upgrade } = state
      const charge = tonnageUpgradeCharge(FROM, TO)
      const review = await reportStep(
        `Operator: choose ${BAND_LABELS[TO]} and review it`,
        async () => {
          await upgrade.followUpgradeTonnageLink()
          return upgrade.chooseBand(TO)
        }
      )
      reportDetails(`${title} review`, review)
      expect(review.newBand).toBe(BAND_LABELS[TO])
      expect(review.row).toContain(`Current tonnage: ${BAND_LABELS[FROM]}`)
      expect(review.requestType).toBe('Upgrade tonnage')
      expect(review.charge).toBe(charge)
      expect(review.total).toBe(charge)

      const submitted = await reportStep('Operator: declare and submit', () =>
        upgrade.submit()
      )
      reportDetails(`${title} submitted`, submitted)
      expect(submitted.submissionReference).toMatch(/^SUB-\d{4}-\d{4,}$/)
      expect(submitted.charges).toEqual({
        adminFee: ADMIN_FEE,
        tonnageBand: tonnageBandCharge(FROM, TO),
        total: charge
      })

      const payment = await reportStep(
        'Operator: pay by card on GOV.UK Pay',
        () => payByCard()
      )
      reportDetails(`${title} payment`, payment)
      // GOV.UK Pay shows the amount without a thousands separator: £1192.00.
      expect(payment.amount.replace(/,/g, '')).toContain(
        charge.replace(/[£,]/g, '')
      )
      expect(payment.paymentReference).not.toBe('')
      Object.assign(state, {
        submissionReference: submitted.submissionReference,
        paymentReference: payment.paymentReference
      })
    })

    it(`${title}: case management offers no query, duly makes it, ${granted ? 'grants' : 'refuses'} it and contacts the applicant`, async function () {
      if (!state.submissionReference) {
        skipBecause(this, 'no upgrade was submitted and paid for')
      }
      const { submissionReference, paymentReference } = state
      await signInToCaseManagement()
      const [item] = await reportStep(
        `Case management: search by submission reference ${submissionReference}`,
        () => findSubmissionInCaseManagement(submissionReference, { count: 1 })
      )
      reportDetails(`${title} work item`, {
        ...item,
        url: `${caseManagementFrontendUrl}/work-items/${item.workItemId}`
      })
      expect(item.organisation).toContain(organisation.name)
      expect(item.organisation).toContain(String(organisation.orgId))
      expect(item.submissionReference).toContain(submissionReference)
      expect(item.requestType).toContain('Upgrade tonnage')
      expect(item.state).toBe(WORK_ITEM_STATES.notStarted)

      await reportStep(
        `Case management: no Query; the bands before and after are ${BAND_LABELS[FROM]} and ${BAND_LABELS[TO]}`,
        async () => {
          await openWorkItem(item.workItemId)
          await expect(CmWorkItemPage.queryLink).not.toBeExisting()
          const summary = $('[data-testid="upgrade-tonnage-band-table"]')
          await expect(summary).toHaveText(
            expect.stringContaining(BAND_LABELS[FROM])
          )
          await expect(summary).toHaveText(
            expect.stringContaining(BAND_LABELS[TO])
          )
        }
      )
      await reportStep(
        `Case management: duly make it, with payment reference ${paymentReference}`,
        async () => {
          const details = await dulyMakeOpenWorkItem({ paymentReference })
          reportDetails(`${title} payment details`, details)
          expect(details.charge).toBe(tonnageUpgradeCharge(FROM, TO))
          await expect(CmWorkItemPage.queryLink).not.toBeExisting()
        }
      )
      await reportStep(
        `Case management: ${granted ? 'grant' : 'refuse'} it and confirm the applicant has been contacted`,
        async () => {
          if (granted) {
            await approveWorkItem({
              note: `Upgrade granted by the tonnage upgrade test (${runId}).`
            })
            await expect(CmWorkItemPage.stateTag).toHaveText(
              WORK_ITEM_STATES.approved
            )
          } else {
            await refuseWorkItem({
              note: `Upgrade refused by the tonnage upgrade test (${runId}).`
            })
            await expect(CmWorkItemPage.stateTag).toHaveText(
              WORK_ITEM_STATES.refused
            )
          }
          await confirmApplicantContact()
          await expect(CmWorkItemPage.stateTag).toHaveText(
            granted ? WORK_ITEM_STATES.granted : WORK_ITEM_STATES.refused
          )
          // "The applicant has been contacted. The tonnage band has (not)
          // been updated on their accreditation."
          await expect(CmWorkItemPage.flashBanner).toHaveText(
            expect.stringMatching(
              granted
                ? /tonnage band has been updated on their accreditation/i
                : /tonnage band has not been updated on their accreditation/i
            )
          )
        }
      )
      state.decided = true
    })

    it(`${title}: the operator sees it ${granted ? `Granted, now on ${BAND_LABELS[TO]}` : `Refused, still on ${BAND_LABELS[FROM]}`}`, async function () {
      if (!state.decided) {
        skipBecause(this, 'case management did not decide it')
      }
      const { upgrade, submissionReference } = state
      const expected = granted ? /granted/i : /refused/i
      let rows = []
      await reportStep(
        `Operator: the change request reads ${granted ? 'Granted' : 'Refused'}`,
        async () => {
          await browser
            .waitUntil(
              async () => {
                rows = await upgrade.changeRequests(submissionReference)
                return rows.length === 1 && expected.test(rows[0].status)
              },
              { timeout: 3 * 60 * 1000, interval: 15000 }
            )
            .catch(() => {})
          reportDetails(`${title} change requests`, rows)
          expect(rows).toHaveLength(1)
          expect(rows[0].type).toContain('Upgrade tonnage')
          expect(rows[0].status).toMatch(expected)
        }
      )
      const band = granted ? TO : FROM
      await reportStep(
        `Operator: Upgrade tonnage shows ${BAND_LABELS[band]}, offering only the bands above it`,
        async () => {
          const path = await upgrade.followUpgradeTonnageLink()
          expect(path).toMatch(/\/upgrade-tonnage\/band$/)
          const { currentBand, offered } = await upgrade.readBandPage()
          expect(currentBand).toBe(
            `Your current tonnage is ${BAND_LABELS[band]}`
          )
          expect(offered).toEqual(bandsAbove(band))
        }
      )
    })
  }
})
