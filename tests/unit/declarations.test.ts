import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const RUNTIME = join(import.meta.dirname, '../../src/runtime')

describe('the types the package ships', () => {
  it('never declare #imports: the names of the app would be lost where the package lives outside its node_modules', () => {
    const files = readdirSync(RUNTIME, { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.ts'))
    expect(files.length).toBeGreaterThan(0)
    expect(files.filter(name => /declare module ['"]#imports['"]/.test(readFileSync(join(RUNTIME, name), 'utf8')))).toEqual([])
  })
})
