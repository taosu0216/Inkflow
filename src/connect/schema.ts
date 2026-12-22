/** A tool's JSON Schema, reduced to the few kinds of input a form and a check understand. */
import { validField, validInput, type Input } from '../connectors'
import { object } from '../http'

export type Shape = { inputs: Record<string, Input>; optional?: string[] }

function rule(schema: unknown): Input {
  const value = object(schema) ? schema : {}
  const choices = value.enum
  if (Array.isArray(choices) && choices.length && choices.length <= 100 && choices.every(item => typeof item === 'string' && item.length <= 200)) return choices as string[]
  const types = [value.type].flat().filter(type => type !== 'null')
  const type = types.length === 1 ? types[0] : undefined
  return type === 'integer' || type === 'number' ? 'number' : type === 'boolean' || type === 'string' ? type : 'json'
}

/** Null when something required cannot be named, so the tool cannot be offered at all. */
export function shapeOf(schema: unknown): Shape | null {
  const value = object(schema) ? schema : {}
  const properties = object(value.properties) ? value.properties : {}
  const required = Array.isArray(value.required) ? value.required.filter((key): key is string => typeof key === 'string') : []
  if (required.length > 40 || !required.every(validField)) return null
  const names = [...required, ...Object.keys(properties).filter(key => validField(key) && !required.includes(key))].slice(0, 40)
  const optional = names.filter(key => !required.includes(key))
  return { inputs: Object.fromEntries(names.map(key => [key, rule(Object.hasOwn(properties, key) ? properties[key] : undefined)])), ...optional.length && { optional } }
}

export function accepts({ inputs, optional = [] }: Shape, value: unknown) {
  return object(value) && Object.keys(value).every(key => Object.hasOwn(inputs, key)) &&
    Object.entries(inputs).every(([key, kind]) => Object.hasOwn(value, key) ? validInput(kind, value[key]) : optional.includes(key))
}
