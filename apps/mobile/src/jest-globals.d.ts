/** Só o que os testes daqui usam: `@types/jest` seria mais uma dependência. */
interface Matchers {
  not: Matchers
  toBe: (value: unknown) => void
  toEqual: (value: unknown) => void
  toBeNull: () => void
  toBeOnTheScreen: () => void
  toBeDisabled: () => void
  toBeGreaterThan: (value: number) => void
  toBeLessThan: (value: number) => void
  toBeCloseTo: (value: number, digits?: number) => void
  toContain: (value: unknown) => void
  toMatch: (value: RegExp | string) => void
  toHaveLength: (value: number) => void
  toThrow: (value?: RegExp | string) => void
  toHaveBeenCalled: () => void
  toHaveBeenCalledTimes: (times: number) => void
  toHaveBeenCalledWith: (...args: unknown[]) => void
}
declare function describe(name: string, run: () => void): void
declare function it(name: string, run: () => void | Promise<void>): void
declare function beforeEach(run: () => void | Promise<void>): void
declare function afterEach(run: () => void | Promise<void>): void
declare function expect(value: unknown): Matchers
declare const jest: {
  mock: (path: string, factory?: () => unknown) => void
  fn: <T extends (...args: never[]) => unknown>(run?: T) => T
  useFakeTimers: (options?: { now?: Date }) => void
  useRealTimers: () => void
  advanceTimersByTimeAsync: (ms: number) => Promise<void>
  requireActual: (path: string) => object
}
