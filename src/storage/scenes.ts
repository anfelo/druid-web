import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { CameraState, SceneElement } from '../core/scene/types'
import type { EditorDefaults } from '../editor/store'
import { createId } from '../shared/ids'
import { DEFAULT_TEXT_FONT } from '../core/text/fonts'

export type SceneDoc = {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  elements: SceneElement[]
  camera: CameraState
  defaults: EditorDefaults
}

export type SceneMeta = {
  id: string
  name: string
  createdAt: number
  updatedAt: number
}

interface DruidDB extends DBSchema {
  scenes: {
    key: string
    value: SceneDoc
    indexes: { 'by-updated': number }
  }
  prefs: {
    key: string
    value: string
  }
}

const DB_NAME = 'druid'
const DB_VERSION = 1
const LAST_SCENE_KEY = 'lastSceneId'

let dbPromise: Promise<IDBPDatabase<DruidDB>> | null = null

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<DruidDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const scenes = db.createObjectStore('scenes', { keyPath: 'id' })
        scenes.createIndex('by-updated', 'updatedAt')
        db.createObjectStore('prefs')
      },
    })
  }
  return dbPromise
}

export function createEmptyScene(name = 'Untitled'): SceneDoc {
  const now = Date.now()
  return {
    id: createId('scene'),
    name,
    createdAt: now,
    updatedAt: now,
    elements: [],
    camera: { x: 0, y: 0, zoom: 1 },
    defaults: {
      strokeColor: '#1e1e1e',
      fillColor: null,
      strokeWidth: 2,
      fontSize: 20,
      fontFamily: DEFAULT_TEXT_FONT,
    },
  }
}

function toMeta(doc: SceneDoc): SceneMeta {
  return {
    id: doc.id,
    name: doc.name,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  }
}

export async function listSceneMeta(): Promise<SceneMeta[]> {
  const db = await getDb()
  const all = await db.getAll('scenes')
  return all
    .map(toMeta)
    .sort((a, b) => b.createdAt - a.createdAt)
}

export async function getScene(id: string): Promise<SceneDoc | undefined> {
  const db = await getDb()
  return db.get('scenes', id)
}

export async function putScene(doc: SceneDoc): Promise<void> {
  const db = await getDb()
  await db.put('scenes', { ...doc, updatedAt: Date.now() })
}

export async function deleteScene(id: string): Promise<void> {
  const db = await getDb()
  await db.delete('scenes', id)
}

export async function getLastSceneId(): Promise<string | null> {
  const db = await getDb()
  return (await db.get('prefs', LAST_SCENE_KEY)) ?? null
}

export async function setLastSceneId(id: string): Promise<void> {
  const db = await getDb()
  await db.put('prefs', id, LAST_SCENE_KEY)
}

/** Ensure at least one scene exists; return the one to open. */
export async function ensureActiveScene(): Promise<SceneDoc> {
  const db = await getDb()
  const lastId = await getLastSceneId()
  if (lastId) {
    const existing = await db.get('scenes', lastId)
    if (existing) return existing
  }

  const all = await db.getAll('scenes')
  if (all.length > 0) {
    all.sort((a, b) => b.updatedAt - a.updatedAt)
    const newest = all[0]
    await setLastSceneId(newest.id)
    return newest
  }

  const scene = createEmptyScene('Untitled')
  await db.put('scenes', scene)
  await setLastSceneId(scene.id)
  return scene
}
