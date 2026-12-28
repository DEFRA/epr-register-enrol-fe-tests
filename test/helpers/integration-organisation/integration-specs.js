// The integration specs (test/specs/integration), by where they run. Imported
// by the wdio configs, so nothing here needs a browser.
//
// On test they run as part of the standard suite: wdio.conf.js adds
// TEST_ENVIRONMENT_INTEGRATION_SPECS to its run when ENVIRONMENT is test, as
// its `integration` suite, and seeds the organisation they share in its
// onPrepare. wdio.integration.conf.js runs the same ones on their own (npm run
// test:integration). On the run's one organisation, accreditation-workflow
// submits one reprocessor and one exporter application and works both through
// case management. in-year-changes then grants the plastic exporter's
// accreditation and makes in-year changes to its overseas sites.
//
// No two applications of a run share a material, so no spec finds an
// accreditation another (or its own earlier attempt, as wdio retries a failed
// spec file from the start) has already applied for. Each tries its list in
// order, taking the first not yet applied for:
//
//   accreditation-workflow  reprocessor: steel, then glass
//                           exporter: paper, then wood, then fibre (seeded
//                           alike)
//   in-year-changes         exporter: plastic, then aluminium; a granted one
//                           is reused only once neither is free
//   tonnage-upgrade         one material each, no fallback: exporter wood,
//                           granted reprocessor aluminium, refused
//                           reprocessor fibre
//
// as SPEC_MATERIALS below, which the specs read. The first choices never
// overlap; the later ones are fallbacks for a retried spec. materials-per-run,
// run after them, fails should two applications of one run share a material.
//
// Elsewhere (dev) only wdio.integration.conf.js runs any, signing in through
// GOV.UK One Login. In order rather than globbed: the case management journey
// acts on a work item that the exporter reapplication creates by submitting,
// and a glob sorts case-management-* ahead of reaccreditation-*.
//
// reprocessor-submission and exporter-overseas-sites-submission are in
// neither: each would submit another application on test, beside the
// workflow's.

/**
 * The materials each spec applies for, in the order it tries them, taking the
 * first not yet applied for (see above).
 */
export const SPEC_MATERIALS = Object.freeze({
  workflowReprocessor: ['steel', 'glass'],
  workflowExporter: ['paper', 'wood', 'fibre'],
  inYearChanges: ['plastic', 'aluminium'],
  // One material each, no fallback: a tonnage scenario whose material is
  // already used this run fails rather than taking another.
  tonnageExporter: ['wood'],
  tonnageReprocessor: ['aluminium'],
  tonnageRefusedReprocessor: ['fibre']
})

export const TEST_ENVIRONMENT_INTEGRATION_SPECS = [
  './test/specs/integration/seeded-organisation.integration.js',
  './test/specs/integration/accreditation-workflow.integration.js',
  './test/specs/integration/in-year-changes.integration.js',
  './test/specs/integration/tonnage-upgrade.integration.js',
  './test/specs/integration/materials-per-run.integration.js',
  './test/specs/integration/ra-460-sign-out.integration.js'
]

export const ONE_LOGIN_INTEGRATION_SPECS = [
  './test/specs/integration/reaccreditation-2027.integration.js',
  './test/specs/integration/case-management-query-2027.integration.js',
  './test/specs/integration/ra-460-sign-out.integration.js'
]

/**
 * Whether a spec as wdio hands it to a hook (an absolute path or a file://
 * URL) is an integration spec.
 *
 * @param {string} spec
 */
export const isIntegrationSpec = (spec) =>
  spec.includes('/test/specs/integration/')

/**
 * Whether a run, as its launcher config says, includes an integration spec:
 * the default run does, as does --suite integration or a --spec naming one
 * (or their directory). Any other --spec or --suite does not.
 *
 * @param {{ spec?: string[], suite?: string[] }} config
 */
export function selectsIntegrationSpecs({ spec = [], suite = [] }) {
  if (spec.length === 0 && suite.length === 0) {
    return true
  }
  return (
    suite.includes('integration') ||
    spec.some(
      (path) =>
        /\/test\/specs\/integration\/?$/.test(path) ||
        TEST_ENVIRONMENT_INTEGRATION_SPECS.some((listed) =>
          path.endsWith(listed.slice(1))
        )
    )
  )
}
