import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { setToken } from '../api'

// jsdom has the dialog element, but not its methods.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
HTMLDialogElement.prototype.close = function () {
  this.open = false
  this.dispatchEvent(new Event('close'))
}

// jsdom has no layout, so there are no sizes to watch.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

// Nor anything to scroll.
Element.prototype.scrollIntoView ??= () => {}

// Leaflet draws lines only when the browser has this SVG method.
Object.defineProperty(SVGSVGElement.prototype, 'createSVGRect', { value: () => ({}) })

afterEach(() => {
  cleanup()
  localStorage.clear()
  setToken(null)
  vi.unstubAllGlobals()
})
