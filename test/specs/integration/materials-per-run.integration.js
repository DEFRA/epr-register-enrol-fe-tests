import { expect } from '@wdio/globals'
import { existsSync, readFileSync } from 'node:fs'

import { ACCREDITATION_APPLICATIONS_FILE } from '../../helpers/integration-organisation/accreditation-applications.js'
import { SPEC_MATERIALS } from '../../helpers/integration-organisation/integration-specs.js'
import { requireSeededOrganisation } from '../../helpers/integration-organisation/index.js'
import { reportDetails } from '../../helpers/report-step.js'

// Run after the specs that apply for accreditation on the run's organisation
// (integration-specs.js): checks that no two of the applications they
// submitted in this run share a material, so none of them reopened an
// accreditation another had already applied for, and that each is one of
// its spec's own materials (SPEC_MATERIALS).
//
// Reads .integration/accreditation-applications.jsonl, where each spec
// records an application as it submits it: those on this run's organisation
// since the run started (INTEGRATION_RUN_STARTED_AT, set by onPrepare). A
// spec's retry records its applications too, so they count.

// A glass registration is recorded by its recycling process
// (glass_re_melt, glass_other).
const materialOf = (recorded) =>
  recorded.startsWith('glass') ? 'glass' : recorded

function applicationsThisRun(organisation) {
  const startedAt = process.env.INTEGRATION_RUN_STARTED_AT
  if (!startedAt) {
    throw new Error(
      'INTEGRATION_RUN_STARTED_AT is not set: run this spec through wdio.conf.js or wdio.integration.conf.js, whose onPrepare sets it'
    )
  }
  if (!existsSync(ACCREDITATION_APPLICATIONS_FILE)) {
    return []
  }
  return readFileSync(ACCREDITATION_APPLICATIONS_FILE, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter(
      (application) =>
        application.organisationId === organisation.id &&
        application.submittedAt >= startedAt
    )
}

describe("Materials per run on the run's organisation - test environment", function () {
  let applications = []

  before(function () {
    if (process.env.ENVIRONMENT !== 'test') {
      this.skip()
    }
    const organisation = requireSeededOrganisation()
    applications = applicationsThisRun(organisation)
    reportDetails(
      'Applications submitted this run',
      applications.map(
        ({
          wasteProcessingType,
          material,
          registrationNumber,
          applicationReference
        }) => ({
          wasteProcessingType,
          material,
          registrationNumber,
          applicationReference
        })
      )
    )
  })

  it('records the applications the specs submitted this run', () => {
    expect(applications.length).toBeGreaterThanOrEqual(1)
  })

  it('gives every application this run a different material', () => {
    const byMaterial = Object.groupBy(applications, ({ material }) =>
      materialOf(material)
    )
    const shared = Object.entries(byMaterial)
      .filter(([, sharing]) => sharing.length > 1)
      .map(
        ([material, sharing]) =>
          `${material}: ${sharing.map(({ wasteProcessingType, applicationReference }) => `${wasteProcessingType} ${applicationReference}`).join(', ')}`
      )
    expect(shared).toEqual([])
  })

  it("applies for each material only from its spec's own list", () => {
    const allowed = {
      reprocessor: SPEC_MATERIALS.workflowReprocessor,
      exporter: [
        ...SPEC_MATERIALS.workflowExporter,
        ...SPEC_MATERIALS.inYearChanges
      ]
    }
    const outside = applications
      .filter(
        ({ wasteProcessingType, material }) =>
          !allowed[wasteProcessingType]?.includes(materialOf(material))
      )
      .map(
        ({ wasteProcessingType, material, applicationReference }) =>
          `${wasteProcessingType} ${material} (${applicationReference})`
      )
    expect(outside).toEqual([])
  })
})
