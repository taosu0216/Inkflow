/** Blocks this person has just put in. Each takes the keyboard once, when it first appears. */
export const justAdded = new Set<string>()
export const newId = () => Math.random().toString(36).slice(2, 8)
