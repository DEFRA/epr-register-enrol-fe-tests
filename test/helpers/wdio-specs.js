import { existsSync, globSync } from 'node:fs'
import path from 'node:path'

// RA-941: how many browser sessions a run against the compose stack uses at
// once. wdio.github.conf.js takes E2E_SESSIONS as maxInstances and compose.yml
// as selenium's SE_NODE_MAX_SESSIONS, and the two must stay equal. They read
// it at different times (compose at `docker compose up`, wdio at each run),
// so set it before both. run-journey-tests sets it for both steps from its
// `sessions` input. Unset, both default to 4: change the two defaults
// together.
export const DEFAULT_E2E_SESSIONS = 4

/** @returns {number} */
export function e2eSessions() {
  const value = process.env.E2E_SESSIONS
  if (value === undefined || value === '') {
    return DEFAULT_E2E_SESSIONS
  }

  const sessions = Number(value)
  if (!Number.isInteger(sessions) || sessions < 1) {
    throw new Error(
      `E2E_SESSIONS must be a whole number of at least 1, not "${value}"`
    )
  }
  return sessions
}

/**
 * wdio's `specs`: every file the pattern matches, with each group's files
 * taken out into one inner array. wdio runs an inner array in a single worker,
 * one file after another in the order given, so specs that share fixed data
 * never overlap. The groups come first, so their (longer) workers start at
 * once. wdio itself does not do the taking out: a file in a group that a
 * pattern also matches would run twice.
 *
 * @param {object} options
 * @param {string} options.rootDir directory the paths are relative to
 * @param {string} options.pattern glob for every spec, e.g. test/specs/**\/*.js
 * @param {string[][]} options.groups paths of the specs that share a worker
 * @returns {Array<string | string[]>} absolute paths
 */
export function specsWithGroups({ rootDir, pattern, groups }) {
  const absolute = (file) => path.resolve(rootDir, file)

  const grouped = groups.map((group) =>
    group.map((file) => {
      if (!existsSync(absolute(file))) {
        throw new Error(`Grouped spec ${file} does not exist`)
      }
      return absolute(file)
    })
  )
  const inGroup = new Set(grouped.flat())

  const rest = globSync(pattern, { cwd: rootDir })
    .map(absolute)
    .filter((file) => !inGroup.has(file))
    .sort()

  return [...grouped, ...rest]
}
