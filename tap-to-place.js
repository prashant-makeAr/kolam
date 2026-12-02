/* globals AFRAME, THREE, XR8 */

const HIT_TEST_TYPES = ['DETECTED_SURFACE', 'ESTIMATED_SURFACE', 'FEATURE_POINT']

/**
 * Places a GLB model on the surface tracked by 8th Wall (or the ground plane fallback)
 * when the user taps on mobile or clicks on desktop.
 */
AFRAME.registerComponent('tap-place', {
  schema: {
    modelSelector: {type: 'string', default: '#treeModel'},
    groundSelector: {type: 'string', default: '#ground'},
    targetScale: {type: 'vec3', default: {x: 7, y: 7, z: 7}},
    initialScale: {type: 'number', default: 0.0001},
    animationDuration: {type: 'number', default: 800},
    tapMoveThreshold: {type: 'number', default: 10},
  },

  init() {
    const sceneEl = this.el.sceneEl || this.el
    this._sceneEl = sceneEl
    this._raycaster = new THREE.Raycaster()
    this._ndc = new THREE.Vector2()
    this._pointerDown = null
    this._groundEl = null
    this._modelAssetEl = null
    this._canvas = null
    this._xrReady = Boolean(window.XR8 && XR8.XrController)

    console.log('[tap-place] Tap-place component initialized.')

    this._onXrLoaded = () => {
      this._xrReady = Boolean(window.XR8 && XR8.XrController)
      console.log('[tap-place] 8th Wall XR8 runtime loaded.', {
        hasXrController: Boolean(window.XR8 && XR8.XrController),
        hasHitTest: Boolean(
          window.XR8 &&
            XR8.XrController &&
            typeof XR8.XrController.hitTest === 'function'
        ),
      })
    }
    window.addEventListener('xrloaded', this._onXrLoaded, {once: true})

    this._onSceneLoaded = () => {
      this.verifyDependencies()
    }
    if (sceneEl.hasLoaded) {
      this.verifyDependencies()
    } else {
      sceneEl.addEventListener('loaded', this._onSceneLoaded, {once: true})
    }

    this._onPointerDown = (event) => {
      if (!event.isPrimary) return
      if (event.pointerType === 'mouse' && event.button !== 0) return
      this._pointerDown = {x: event.clientX, y: event.clientY}
    }

    this._onPointerCancel = () => {
      this._pointerDown = null
    }

    this._onPointerUp = (event) => {
      if (!event.isPrimary || !this._pointerDown) return
      if (event.pointerType === 'mouse' && event.button !== 0) return

      const dx = event.clientX - this._pointerDown.x
      const dy = event.clientY - this._pointerDown.y
      this._pointerDown = null

      if (Math.hypot(dx, dy) > this.data.tapMoveThreshold) {
        console.log('[tap-place] Ignoring drag/gesture beyond tap threshold.')
        return
      }

      console.log('[tap-place] Screen interaction detected.', {
        pointerType: event.pointerType,
        clientX: event.clientX,
        clientY: event.clientY,
      })

      this.handleTap(event.clientX, event.clientY)
    }

    this._attachCanvasListeners = () => {
      const {canvas} = sceneEl
      if (!canvas || this._canvas === canvas) return
      canvas.addEventListener('pointerdown', this._onPointerDown)
      canvas.addEventListener('pointerup', this._onPointerUp)
      canvas.addEventListener('pointercancel', this._onPointerCancel)
      this._canvas = canvas
    }

    if (sceneEl.canvas) {
      this._attachCanvasListeners()
    } else {
      sceneEl.addEventListener('renderstart', this._attachCanvasListeners, {once: true})
    }
  },

  verifyDependencies() {
    this._groundEl = document.querySelector(this.data.groundSelector)
    if (this._groundEl) {
      console.log('[tap-place] Ground element detected.', {
        selector: this.data.groundSelector,
        id: this._groundEl.id,
      })
    } else {
      console.error(
        `[tap-place] Missing ground element for selector "${this.data.groundSelector}".`
      )
    }

    this._modelAssetEl = document.querySelector(this.data.modelSelector)
    if (this._modelAssetEl) {
      console.log('[tap-place] Model asset detected.', {
        selector: this.data.modelSelector,
        src: this._modelAssetEl.getAttribute('src'),
      })
    } else {
      console.error(
        `[tap-place] Missing model asset for selector "${this.data.modelSelector}".`
      )
    }
  },

  handleTap(clientX, clientY) {
    if (!this._modelAssetEl) {
      this._modelAssetEl = document.querySelector(this.data.modelSelector)
    }
    if (!this._modelAssetEl) {
      console.error('[tap-place] Model loading failed: missing model asset element.')
      return
    }

    const canvas = this._canvas || this._sceneEl.canvas
    if (!canvas) {
      console.error('[tap-place] Invalid intersection detected: WebGL canvas is not ready.')
      return
    }

    const rect = canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) {
      console.error('[tap-place] Invalid intersection detected: canvas has zero dimensions.')
      return
    }

    const normX = (clientX - rect.left) / rect.width
    const normY = (clientY - rect.top) / rect.height
    if (normX < 0 || normX > 1 || normY < 0 || normY > 1) {
      console.warn('[tap-place] Invalid intersection detected: tap outside canvas bounds.')
      return
    }

    // 1. Prefer 8th Wall SLAM hitTest on tracked real-world surfaces
    let placement = this.hitTestEighthWall(normX, normY)

    // 2. Fall back to Three.js raycasting against the ground mesh
    if (!placement) {
      placement = this.raycastGround(normX, normY)
    }

    if (!placement || !this.isValidPoint(placement.point)) {
      console.warn('[tap-place] Invalid intersection detected: no surface or ground hit.')
      return
    }

    console.log('[tap-place] Valid intersection detected.', {
      source: placement.source,
      hitType: placement.hitType || null,
    })
    console.log('[tap-place] Placement coordinates calculated.', placement.point)

    this.placeModel(placement.point)
  },

  hitTestEighthWall(normX, normY) {
    if (!window.XR8 || !XR8.XrController || typeof XR8.XrController.hitTest !== 'function') {
      return null
    }

    try {
      console.log('[tap-place] Raycast executed (8th Wall XR8.XrController.hitTest).', {
        normX,
        normY,
      })
      const hits = XR8.XrController.hitTest(normX, normY, HIT_TEST_TYPES)
      if (!Array.isArray(hits) || hits.length === 0) {
        return null
      }

      const bestHit = hits[0]
      if (!bestHit || !this.isValidPoint(bestHit.position)) {
        return null
      }

      return {
        source: 'xr8-hittest',
        hitType: bestHit.type || 'UNKNOWN',
        point: {
          x: bestHit.position.x,
          y: bestHit.position.y,
          z: bestHit.position.z,
        },
      }
    } catch (err) {
      console.warn('[tap-place] 8th Wall hitTest threw an error; falling back to ground raycast.', err)
      return null
    }
  },

  raycastGround(normX, normY) {
    if (!this._groundEl) {
      this._groundEl = document.querySelector(this.data.groundSelector)
    }
    if (!this._groundEl || !this._groundEl.object3D) {
      console.error('[tap-place] Missing ground element or Three.js object3D for raycast.')
      return null
    }

    const {camera} = this._sceneEl
    if (!camera) {
      console.error('[tap-place] Active A-Frame camera not available for raycast.')
      return null
    }

    camera.updateMatrixWorld(true)
    this._groundEl.object3D.updateMatrixWorld(true)

    this._ndc.set(normX * 2 - 1, -(normY * 2 - 1))
    this._raycaster.setFromCamera(this._ndc, camera)

    console.log('[tap-place] Raycast executed (THREE.Raycaster against ground).', {
      ndcX: this._ndc.x,
      ndcY: this._ndc.y,
    })

    const intersects = this._raycaster.intersectObject(this._groundEl.object3D, true)
    if (!intersects || intersects.length === 0 || !this.isValidPoint(intersects[0].point)) {
      return null
    }

    const {point} = intersects[0]
    return {
      source: 'ground-raycaster',
      point: {
        x: point.x,
        y: point.y,
        z: point.z,
      },
    }
  },

  isValidPoint(point) {
    return (
      Boolean(point) &&
      Number.isFinite(point.x) &&
      Number.isFinite(point.y) &&
      Number.isFinite(point.z)
    )
  },

  placeModel(point) {
    const {initialScale, targetScale, animationDuration, modelSelector} = this.data
    const newElement = document.createElement('a-entity')

    newElement.setAttribute('position', {
      x: point.x,
      y: point.y,
      z: point.z,
    })

    const randomYRotation = Math.random() * 360
    newElement.setAttribute('rotation', `0 ${randomYRotation} 0`)

    newElement.setAttribute('visible', 'false')
    newElement.setAttribute('scale', `${initialScale} ${initialScale} ${initialScale}`)

    newElement.setAttribute('shadow', {
      receive: false,
    })

    const onModelLoaded = () => {
      newElement.removeEventListener('model-error', onModelError)
      console.log('[tap-place] Model loaded successfully.')

      newElement.setAttribute('visible', 'true')
      newElement.setAttribute('animation', {
        property: 'scale',
        to: `${targetScale.x} ${targetScale.y} ${targetScale.z}`,
        easing: 'easeOutElastic',
        dur: animationDuration,
      })

      console.log('[tap-place] Animation started.', {
        to: `${targetScale.x} ${targetScale.y} ${targetScale.z}`,
        dur: animationDuration,
      })
    }

    const onModelError = (event) => {
      newElement.removeEventListener('model-loaded', onModelLoaded)
      console.error('[tap-place] Model loading failed.', event.detail || event)
      if (newElement.parentNode) {
        newElement.parentNode.removeChild(newElement)
      }
    }

    newElement.addEventListener('model-loaded', onModelLoaded, {once: true})
    newElement.addEventListener('model-error', onModelError, {once: true})

    console.log('[tap-place] Model loading started.', {modelSelector})
    newElement.setAttribute('gltf-model', modelSelector)
    this._sceneEl.appendChild(newElement)
  },

  remove() {
    window.removeEventListener('xrloaded', this._onXrLoaded)
    if (this._sceneEl) {
      this._sceneEl.removeEventListener('loaded', this._onSceneLoaded)
      this._sceneEl.removeEventListener('renderstart', this._attachCanvasListeners)
    }
    if (this._canvas) {
      this._canvas.removeEventListener('pointerdown', this._onPointerDown)
      this._canvas.removeEventListener('pointerup', this._onPointerUp)
      this._canvas.removeEventListener('pointercancel', this._onPointerCancel)
      this._canvas = null
    }
  },
})
