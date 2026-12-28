import { limits } from '../protocol/limits'

// The remembered name, cut to the cap: maxLength cuts what is typed, not a name stored earlier.
export const storedName = (storage: Pick<Storage, 'getItem'>) =>
  (storage.getItem('name') ?? '').slice(0, limits.name)
