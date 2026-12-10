import type { TextElement } from '../scene/types'
import { getTextLayout } from '../text/layout'
import type { Measure } from './graph'

/** Measure with the same layout engine the canvas and exporters use. */
export function createDomMeasure(fontFamily: string): Measure {
  return (text, fontSize) => {
    const el: TextElement = {
      id: 'measure',
      type: 'text',
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      rotation: 0,
      strokeColor: '#000',
      fillColor: null,
      strokeWidth: 0,
      text,
      fontSize,
      fontFamily,
      textAlign: 'center',
      autoSize: true,
      scale: 1,
    }
    const { width, height } = getTextLayout(el)
    return { width, height }
  }
}
