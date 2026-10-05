import type { CameraState } from '../scene/types'
import type { Vec2 } from '../../shared/math'
import { clamp } from '../../shared/math'

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 8

export type Viewport = {
  width: number
  height: number
}

export function worldToScreen(
  world: Vec2,
  camera: CameraState,
  viewport: Viewport,
): Vec2 {
  return {
    x: (world.x - camera.x) * camera.zoom + viewport.width / 2,
    y: (world.y - camera.y) * camera.zoom + viewport.height / 2,
  }
}

export function screenToWorld(
  screen: Vec2,
  camera: CameraState,
  viewport: Viewport,
): Vec2 {
  return {
    x: (screen.x - viewport.width / 2) / camera.zoom + camera.x,
    y: (screen.y - viewport.height / 2) / camera.zoom + camera.y,
  }
}

/** Zoom toward a screen-space point; returns updated camera. */
export function zoomAt(
  camera: CameraState,
  viewport: Viewport,
  screenPoint: Vec2,
  factor: number,
): CameraState {
  const before = screenToWorld(screenPoint, camera, viewport)
  const zoom = clamp(camera.zoom * factor, MIN_ZOOM, MAX_ZOOM)
  const next = { ...camera, zoom }
  const after = screenToWorld(screenPoint, next, viewport)
  return {
    x: camera.x + (before.x - after.x),
    y: camera.y + (before.y - after.y),
    zoom,
  }
}

export function panCamera(camera: CameraState, dxScreen: number, dyScreen: number): CameraState {
  return {
    ...camera,
    x: camera.x - dxScreen / camera.zoom,
    y: camera.y - dyScreen / camera.zoom,
  }
}

/**
 * World → clip-space uniforms for WGSL:
 * clipX = 2 * (worldX - camX) * zoom / width
 * clipY = -2 * (worldY - camY) * zoom / height
 */
export function cameraUniforms(
  camera: CameraState,
  viewport: Viewport,
): Float32Array {
  // layout: camX, camY, zoom, width, height, pad...
  return new Float32Array([
    camera.x,
    camera.y,
    camera.zoom,
    viewport.width,
    viewport.height,
    0,
    0,
    0,
  ])
}
