import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as Y from 'yjs'
import * as sync from 'y-protocols/sync'
import type { Project } from '../domain'
import {encode as base64} from '../http'

export type Cursor = { id: number; clock: number; json: string }

export function nativeState(project: Project) {
  if (project.kind !== 'board' && project.kind !== 'document') return null
  const key = project.kind + '.json'
  const { version, update, epoch = '' } = JSON.parse(project.files[key])
  if (version !== 1 || typeof update !== 'string' || typeof epoch !== 'string' ||
      !/^[\w-]{0,64}$/.test(epoch)) throw Error('Invalid document')
  const doc = new Y.Doc()
  Y.applyUpdate(doc, Uint8Array.from(atob(update), c => c.charCodeAt(0)))
  return { key, doc, epoch: epoch as string }
}

function encode(project: Project, key: string, doc: Y.Doc, epoch: string): Project {
  const bytes = Y.encodeStateAsUpdate(doc)
  const value = JSON.stringify({ version: 1, epoch, update: base64(bytes) })
  return { ...project, files: { ...project.files, [key]: value } }
}

export function replayNative(project:Project,changes:Uint8Array[]) {
  const state=nativeState(project)
  if(!state) throw Error('Missing native checkpoint')
  for(const update of changes) Y.applyUpdate(state.doc,update)
  return encode(project,state.key,state.doc,state.epoch)
}

// A restore starts a new document lineage. Peers from an earlier lineage must reload before syncing.
export function replaceNative(project: Project, previous?: Project) {
  const state = nativeState(project)
  if (!state || (previous?.kind === project.kind &&
      previous.files[state.key] === project.files[state.key])) return project
  return encode(project, state.key, state.doc, crypto.randomUUID())
}

function packet(type: number) {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, type)
  return encoder
}

export function initialSync(doc: Y.Doc) {
  const encoder = packet(0)
  sync.writeSyncStep1(encoder, doc)
  return encoding.toUint8Array(encoder)
}

export function nativeUpdate(delta: Uint8Array) {
  const encoder = packet(0)
  sync.writeUpdate(encoder, delta)
  return encoding.toUint8Array(encoder)
}

// Decode into a throwaway copy so a malformed or oversized write never changes a peer's next read.
export function syncUpdate(project: Project, message: Uint8Array): {
  draft?: Project; reply?: Uint8Array; broadcast?: Uint8Array; delta?: Uint8Array
} {
  const state = nativeState(project)
  if (!state) throw Error('No document')
  const { doc, key, epoch } = state
  const decoder = decoding.createDecoder(message)
  if (decoding.readVarUint(decoder) !== 0) throw Error('Invalid sync frame')
  const step = decoding.readVarUint(decoder)
  const encoder = packet(0)
  if (step === sync.messageYjsSyncStep1) {
    sync.readSyncStep1(decoder, encoder, doc)
    return { reply: encoding.toUint8Array(encoder) }
  }
  if (step !== sync.messageYjsSyncStep2 && step !== sync.messageYjsUpdate) throw Error('Invalid step')
  let delta:Uint8Array|undefined
  doc.on('update', (update: Uint8Array) => {
    delta = update
    sync.writeUpdate(encoder, update)
  })
  Y.applyUpdate(doc, decoding.readVarUint8Array(decoder))
  if (!delta) return {}
  return { draft: encode(project, key, doc, epoch), broadcast: encoding.toUint8Array(encoder),delta }
}

// Retain the latest single-client awareness state on the hibernating socket, never in history.
export function readCursor(message: Uint8Array): Cursor {
  const packet = decoding.createDecoder(message)
  if (decoding.readVarUint(packet) !== 1) throw Error('Invalid awareness')
  const decoder = decoding.createDecoder(decoding.readVarUint8Array(packet))
  if (decoding.readVarUint(decoder) !== 1) throw Error('Expected one cursor')
  const id = decoding.readVarUint(decoder)
  const clock = decoding.readVarUint(decoder)
  const json = decoding.readVarString(decoder)
  const value = JSON.parse(json)
  if (typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid cursor')
  return { id, clock, json }
}

export function cursorMessage(cursor: Cursor) {
  const body = encoding.createEncoder()
  encoding.writeVarUint(body, 1)
  encoding.writeVarUint(body, cursor.id)
  encoding.writeVarUint(body, cursor.clock)
  encoding.writeVarString(body, cursor.json)
  const encoder = packet(1)
  encoding.writeVarUint8Array(encoder, encoding.toUint8Array(body))
  return encoding.toUint8Array(encoder)
}
