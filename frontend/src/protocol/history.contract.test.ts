import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { strictHistorySchema } from './snapshot'

// Written by HistoryContractSpec through the production encoder; sbt test empties and refills it.
const dir = fileURLToPath(new URL('../../../target/contract-history/', import.meta.url))
const states = existsSync(dir) ? readdirSync(dir).filter(file => file.endsWith('.json')) : []

describe('the history contract', () => {
  it('has server histories to check', () => {
    expect(states, `no histories in ${dir}: run sbt test first`).not.toHaveLength(0)
  })

  it.each(states)('parses %s with the strict schema', file => {
    const parsed = strictHistorySchema.safeParse(JSON.parse(readFileSync(dir + file, 'utf8')))
    expect(parsed.error?.issues ?? []).toEqual([])
  })
})
