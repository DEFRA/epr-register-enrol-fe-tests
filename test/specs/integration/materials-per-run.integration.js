import { expect } from '@wdio/globals'

import {
  applicationsThisRun,
  materialOf,
  registrationKey
} from '../../helpers/integration-organisation/accreditation-applications.js'
import { SPEC_MATERIALS } from '../../helpers/integration-organisation/integration-specs.js'
import { requireSeededOrganisation } from '../../helpers/integration-organisation/index.js'
import { reportDetails } from '../../helpers/report-step.js'

// Run after the specs that apply for accreditation on the run's organisation
// (integration-specs.js): checks that no two of the applications they
// submitted in this run share a registration (waste processing type and
// material), so none of them reopened an accreditation another had already
// applied for, and that each is one of its spec's own materials
// (SPEC_MATERIALS).
//
// Reads .integration/accreditation-applications.jsonl, where each spec
// records an application as it submits it: those on this run's organisation
// since the run started (INTEGRATION_RUN_STARTED_AT, set by onPrepare). A
// spec's retry records its applications too, so they count.

describe("Materials per run on the run's organisation - test environment", function () {
  let applications = []

  before(function () {
    if (process.env.ENVIRONMENT !== 'test') {
      this.skip()
    }
    const organisation = requireSeededOrganisation()
    applications = applicationsThisRun(organisation.id)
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

  it('gives every application this run a different registration', () => {
    const byRegistration = Object.groupBy(applications, registrationKey)
    const shared = Object.entries(byRegistration)
      .filter(([, sharing]) => sharing.length > 1)
      .map(
        ([registration, sharing]) =>
          `${registration}: ${sharing.map(({ spec, applicationReference }) => `${applicationReference} (${spec ?? 'unknown spec'})`).join(', ')}`
      )
    expect(shared).toEqual([])
  })

  it("applies for each material only from its spec's own list", () => {
    const allowed = {
      reprocessor: [
        ...SPEC_MATERIALS.workflowReprocessor,
        ...SPEC_MATERIALS.tonnageReprocessor,
        ...SPEC_MATERIALS.tonnageRefusedReprocessor
      ],
      exporter: [
        ...SPEC_MATERIALS.workflowExporter,
        ...SPEC_MATERIALS.inYearChanges,
        ...SPEC_MATERIALS.tonnageExporter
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
