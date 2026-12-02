// Component that places a model on a surface tracked by 8th Wall where the user taps
/* globals AFRAME, XR8 */

const HIT_TEST_TYPES = ['DETECTED_SURFACE', 'ESTIMATED_SURFACE', 'FEATURE_POINT']
const TAP_MOVE_THRESHOLD_PX = 10

AFRAME.registerComponent('tap-place', {
  init() {
    const sceneEl = this.el.sceneEl || this.el
    let pointerDownPos = null

    const onPointerDown = (event) => {
      if (!event.isPrimary) return
      pointerDownPos = {x: event.clientX, y: event.clientY}
    }

    const onPointerCancel = () => {
      pointerDownPos = null
    }

    const onPointerUp = (event) => {
      if (!event.isPrimary || !pointerDownPos) return

      const dx = event.clientX - pointerDownPos.x
      const dy = event.clientY - pointerDownPos.y
      pointerDownPos = null

      if (Math.hypot(dx, dy) > TAP_MOVE_THRESHOLD_PX) return

      const hit = this.hitTestSurface(event.clientX, event.clientY)
      if (!hit) return

      this.placeModel(hit.position)
    }

    const attachCanvasListeners = () => {
      const {canvas} = sceneEl
      if (!canvas) return
      canvas.addEventListener('pointerdown', onPointerDown)
      canvas.addEventListener('pointerup', onPointerUp)
      canvas.addEventListener('pointercancel', onPointerCancel)
      this._canvas = canvas
      this._onPointerDown = onPointerDown
      this._onPointerUp = onPointerUp
      this._onPointerCancel = onPointerCancel
    }

    if (sceneEl.canvas) {
      attachCanvasListeners()
    } else {
      sceneEl.addEventListener('renderstart', attachCanvasListeners, {once: true})
    }
  },

  hitTestSurface(clientX, clientY) {
    if (!window.XR8 || !XR8.XrController || typeof XR8.XrController.hitTest !== 'function') {
      return null
    }

    const sceneEl = this.el.sceneEl || this.el
    const {canvas} = sceneEl
    if (!canvas) return null

    const rect = canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null

    const tapX = (clientX - rect.left) / rect.width
    const tapY = (clientY - rect.top) / rect.height
    if (tapX < 0 || tapX > 1 || tapY < 0 || tapY > 1) return null

    try {
      const hits = XR8.XrController.hitTest(tapX, tapY, HIT_TEST_TYPES)
      return hits && hits.length > 0 ? hits[0] : null
    } catch (err) {
      console.warn('8th Wall hitTest failed:', err)
      return null
    }
  },

  placeModel(position) {
    const sceneEl = this.el.sceneEl || this.el
    const newElement = document.createElement('a-entity')

    newElement.setAttribute('position', {
      x: position.x,
      y: position.y,
      z: position.z,
    })

    const randomYRotation = Math.random() * 360
    newElement.setAttribute('rotation', `0 ${randomYRotation} 0`)

    newElement.setAttribute('visible', 'false')
    newElement.setAttribute('scale', '0.0001 0.0001 0.0001')

    newElement.setAttribute('shadow', {
      receive: false,
    })

    newElement.setAttribute('gltf-model', '#treeModel')
    sceneEl.appendChild(newElement)

    newElement.addEventListener(
      'model-loaded',
      () => {
        // Reveal and pop in the model once its glTF asset finishes loading
        newElement.setAttribute('visible', 'true')
        newElement.setAttribute('animation', {
          property: 'scale',
          to: '7 7 7',
          easing: 'easeOutElastic',
          dur: 800,
        })
      },
      {once: true}
    )
  },

  remove() {
    if (this._canvas) {
      this._canvas.removeEventListener('pointerdown', this._onPointerDown)
      this._canvas.removeEventListener('pointerup', this._onPointerUp)
      this._canvas.removeEventListener('pointercancel', this._onPointerCancel)
    }
  },
})
