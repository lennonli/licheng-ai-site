/**
 * Apple Liquid Glass Optical Engine (iOS 26 / macOS 26 Tahoe) for ai.licheng.uk
 *
 * Physics & optical model grounded in open-source benchmarks:
 * - Snell's Law squircle bezel refraction & RGB chromatic dispersion
 *   (0kzh/glisse [MIT] & kube.io/blog/liquid-glass-css-svg)
 * - Measured iOS 26.1 / macOS 26 directional specular rim lighting
 *   (diagonal key/fill rim + horizontal pill top/bottom specular lips)
 * - Cross-browser progressive enhancement:
 *   * Chromium: live SVG <feDisplacementMap> refraction + chromatic dispersion + retina specular rim
 *   * Safari / Firefox: native high-saturation frost + identical retina specular rim + pointer sheen
 */

const SVG_NS = 'http://www.w3.org/2000/svg'
const MAX_REFRACT_AREA = 96_000
const GLASS_IOR = 1.5
const RIM_WIDTH = 1.35
const EDGE_WIDTH = 0.6
const GLOW_REACH = 7.5
const GLOW_FALL = 2.2
const GLOW_STRENGTH = 0.3

export type GlassMode = 'bevel' | 'dome' | 'bar'
export type RimStyle = 'diagonal' | 'along'

export interface GlassConfig {
  mode: GlassMode
  rim: RimStyle
  refract: boolean
  interactive: boolean
  dispersion: number
  intensity: number
  isDarkSurface?: boolean
}

interface EdgeSample {
  distance: number
  nx: number
  ny: number
}

interface Shape {
  width: number
  height: number
  radius: number
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

let svgDefs: SVGDefsElement | null = null
const filterCache = new Map<string, string>()
const rimCache = new Map<string, string>()
let filterCounter = 0

function getSvgDefs(): SVGDefsElement {
  if (svgDefs && svgDefs.isConnected) return svgDefs
  const existing = document.getElementById('lc-lg-svg-defs')
  if (existing instanceof SVGDefsElement) {
    svgDefs = existing
    return svgDefs
  }
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('width', '0')
  svg.setAttribute('height', '0')
  svg.setAttribute('aria-hidden', 'true')
  svg.style.cssText =
    'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;z-index:-1;'
  const defs = document.createElementNS(SVG_NS, 'defs') as SVGDefsElement
  defs.id = 'lc-lg-svg-defs'
  svg.appendChild(defs)
  document.body.appendChild(svg)
  svgDefs = defs
  return defs
}

function createSvgEl(name: string, attrs: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(SVG_NS, name)
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value))
  }
  return el
}

/** Only Chromium reliably applies SVG url(#id) filters inside CSS backdrop-filter. */
export function supportsSvgBackdropFilter(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  return /Chrom(?:e|ium)\//i.test(ua) && !/Firefox\//i.test(ua)
}

export function prefersReducedTransparency(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-transparency: reduce)').matches
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Exact signed distance and outward unit normal for a centered rounded rectangle. */
function roundedRectEdge(
  x: number,
  y: number,
  halfWidth: number,
  halfHeight: number,
  radius: number,
  out: EdgeSample
): void {
  const qx = Math.abs(x) - (halfWidth - radius)
  const qy = Math.abs(y) - (halfHeight - radius)
  const sx = x < 0 ? -1 : 1
  const sy = y < 0 ? -1 : 1

  if (qx > 0 && qy > 0) {
    const len = Math.hypot(qx, qy)
    const inv = len > 1e-6 ? 1 / len : 0
    out.distance = len - radius
    out.nx = sx * qx * inv
    out.ny = sy * qy * inv
    return
  }
  if (qx > qy) {
    out.distance = qx - radius
    out.nx = sx
    out.ny = 0
    return
  }
  out.distance = qy - radius
  out.nx = 0
  out.ny = sy
}

/** Precompute Snell's Law refraction displacement table along a squircle glass bezel. */
function snellProfile(bezel: number, thickness: number): { samples: Float32Array; maximum: number } {
  const count = 128
  const samples = new Float32Array(count)
  let maximum = 0
  for (let i = 0; i < count; i++) {
    const t = Math.max(0.002, i / (count - 1))
    const surface = Math.pow(1 - Math.pow(1 - t, 4), 0.25)
    const slope = Math.pow(1 - t, 3) / Math.max(Math.pow(surface, 3), 1e-4)
    const incident = Math.atan(slope)
    const refracted = Math.asin(clamp(Math.sin(incident) / GLASS_IOR, -0.999, 0.999))
    const shift = Math.tan(incident - refracted) * (thickness + surface * bezel)
    samples[i] = shift
    if (shift > maximum) maximum = shift
  }
  return { samples, maximum: Math.max(maximum, 1e-4) }
}

function readShape(el: HTMLElement): Shape | null {
  const rect = el.getBoundingClientRect()
  const width = Math.round(rect.width)
  const height = Math.round(rect.height)
  if (width < 12 || height < 12) return null
  const style = getComputedStyle(el)
  const rawRadius = parseFloat(style.borderTopLeftRadius) || 0
  const radius = Math.round(clamp(rawRadius, 0, Math.min(width, height) / 2))
  return { width, height, radius }
}

/**
 * Generate & cache a Chromium SVG backdrop refraction filter with Snell's Law bezel
 * bending and subtle RGB chromatic dispersion.
 */
function ensureDisplacementFilter(shape: Shape, config: GlassConfig): string | null {
  if (!config.refract || !supportsSvgBackdropFilter()) return null
  const area = shape.width * shape.height
  if (area > MAX_REFRACT_AREA) return null

  // Bucket dimensions slightly to maximize cache hits across similar pills
  const w = Math.max(16, Math.round(shape.width / 2) * 2)
  const h = Math.max(16, Math.round(shape.height / 2) * 2)
  const r = clamp(Math.round(shape.radius / 2) * 2, 0, Math.min(w, h) / 2)
  const key = `${w}x${h}r${r}|${config.mode}|${config.intensity}|${config.dispersion}`

  const existing = filterCache.get(key)
  if (existing) return existing

  const minSide = Math.min(w, h)
  const isDome = config.mode === 'dome'
  const isBar = config.mode === 'bar'
  const bezel = isDome
    ? minSide * 0.46
    : isBar
      ? clamp(minSide * 0.34, 10, 18)
      : clamp(minSide * 0.28, 7, 16)
  const thickness = isDome
    ? minSide * 0.38
    : isBar
      ? clamp(minSide * 0.3, 10, 18)
      : clamp(minSide * 0.24, 8, 16)

  const { samples, maximum } = snellProfile(bezel, thickness)

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const img = ctx.createImageData(w, h)
  // Fill neutral displacement (R=128, G=128, B=128, A=255) in one fast pass
  const view32 = new Uint32Array(img.data.buffer)
  view32.fill(0xff808080)

  const data = img.data
  const hw = w / 2
  const hh = h / 2
  const edge: EdgeSample = { distance: 0, nx: 0, ny: 0 }
  const skipBand = bezel + 2

  for (let row = 0; row < h; row++) {
    const py = row + 0.5 - hh
    const distY = hh - Math.abs(py)
    const innerX =
      !isDome && distY > skipBand ? hw - Math.max(skipBand, distY < r ? r : 0) : 0
    const skipFrom = innerX > 0 ? Math.ceil(hw - innerX) : w
    const skipTo = w - skipFrom

    for (let col = 0; col < w; col++) {
      if (col === skipFrom && skipTo > skipFrom) col = skipTo
      const px = col + 0.5 - hw
      roundedRectEdge(px, py, hw, hh, r, edge)
      const depth = -edge.distance
      if (depth < 0 || depth >= bezel) continue

      const pos = (depth / bezel) * (samples.length - 1)
      const idx = Math.floor(pos)
      const a = samples[idx]
      const b = samples[Math.min(idx + 1, samples.length - 1)]
      const shift = a + (b - a) * (pos - idx)
      const norm = shift / maximum

      const offset = (row * w + col) * 4
      data[offset] = Math.round(clamp(127.5 + edge.nx * norm * 127.5, 0, 255))
      data[offset + 1] = Math.round(clamp(127.5 + edge.ny * norm * 127.5, 0, 255))
      data[offset + 2] = 128
      data[offset + 3] = 255
    }
  }

  ctx.putImageData(img, 0, 0)
  const mapUrl = canvas.toDataURL('image/png')

  const scale = clamp(maximum * config.intensity, 4, isDome ? 24 : 18)
  const id = `lc-lg-f${++filterCounter}`
  const box = { x: 0, y: 0, width: w, height: h }

  const filter = createSvgEl('filter', {
    id,
    ...box,
    filterUnits: 'userSpaceOnUse',
    primitiveUnits: 'userSpaceOnUse',
    'color-interpolation-filters': 'sRGB'
  })

  filter.appendChild(
    createSvgEl('feImage', {
      href: mapUrl,
      ...box,
      preserveAspectRatio: 'none',
      result: 'field'
    })
  )

  if (config.dispersion > 0.005) {
    const spread = config.dispersion
    const channels: ReadonlyArray<[string, number, string]> = [
      ['r', 1 + spread, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0'],
      ['g', 1, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0'],
      ['b', 1 - spread, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0']
    ]
    for (const [name, factor, matrix] of channels) {
      filter.appendChild(
        createSvgEl('feDisplacementMap', {
          in: 'SourceGraphic',
          in2: 'field',
          scale: (scale * factor).toFixed(2),
          xChannelSelector: 'R',
          yChannelSelector: 'G',
          result: `${name}-disp`
        })
      )
      filter.appendChild(
        createSvgEl('feColorMatrix', {
          in: `${name}-disp`,
          type: 'matrix',
          values: matrix,
          result: name
        })
      )
    }
    filter.appendChild(
      createSvgEl('feComposite', {
        in: 'r',
        in2: 'g',
        operator: 'arithmetic',
        k2: 1,
        k3: 1,
        result: 'rg'
      })
    )
    filter.appendChild(
      createSvgEl('feComposite', {
        in: 'rg',
        in2: 'b',
        operator: 'arithmetic',
        k2: 1,
        k3: 1
      })
    )
  } else {
    filter.appendChild(
      createSvgEl('feDisplacementMap', {
        in: 'SourceGraphic',
        in2: 'field',
        scale: scale.toFixed(2),
        xChannelSelector: 'R',
        yChannelSelector: 'G'
      })
    )
  }

  getSvgDefs().appendChild(filter)
  filterCache.set(key, id)
  return id
}

/**
 * Generate & cache retina directional specular rim PNG (works identically in Chrome, Safari, Firefox).
 * Follows iOS 26.1 measured key/fill diagonal light and macOS 26 top/bottom lip glow.
 */
function ensureRimUrl(shape: Shape, rimStyle: RimStyle, darkTheme: boolean): string | null {
  const density = Math.min(window.devicePixelRatio || 1, 2)
  const w = Math.max(16, Math.round(shape.width / 2) * 2)
  const h = Math.max(16, Math.round(shape.height / 2) * 2)
  const r = clamp(Math.round(shape.radius / 2) * 2, 0, Math.min(w, h) / 2)
  const key = `${w}x${h}r${r}|${rimStyle}|${darkTheme ? 'd' : 'l'}|${density}`

  const existing = rimCache.get(key)
  if (existing) return existing

  const cols = Math.max(1, Math.round(w * density))
  const rows = Math.max(1, Math.round(h * density))
  const canvas = document.createElement('canvas')
  canvas.width = cols
  canvas.height = rows
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const img = ctx.createImageData(cols, rows)
  const data = img.data
  const hw = w / 2
  const hh = h / 2
  const halfPx = 0.5 / density
  const edge: EdgeSample = { distance: 0, nx: 0, ny: 0 }

  // Calibrated specular luminance + subtle hairline contour
  const shine =
    rimStyle === 'along'
      ? darkTheme
        ? 0.42
        : 0.72
      : darkTheme
        ? 0.36
        : 0.62
  const edgeRgb: [number, number, number] = darkTheme ? [255, 255, 255] : [0, 0, 0]
  const edgeAlpha = darkTheme ? 0.14 : 0.085
  const band = (rimStyle === 'along' ? GLOW_REACH : 2.6 * RIM_WIDTH) + 2 / density

  for (let row = 0; row < rows; row++) {
    const py = ((row + 0.5) / rows) * h - hh
    const distY = hh - Math.abs(py)
    if (rimStyle === 'along' && distY > band && r < hh - band) {
      // Still render subtle curved left/right specular corners on pill ends
    }
    const innerX = distY > band ? hw - Math.max(band, distY < r ? r : 0) : 0
    const skipFrom = innerX > 0 ? Math.ceil(((hw - innerX) / w) * cols) : cols
    const skipTo = cols - skipFrom

    for (let col = 0; col < cols; col++) {
      if (col === skipFrom && skipTo > skipFrom) col = skipTo
      const px = ((col + 0.5) / cols) * w - hw
      roundedRectEdge(px, py, hw, hh, r, edge)
      const depth = -edge.distance
      if (depth < -halfPx || depth > band) continue

      const cover = clamp((depth + halfPx) * density, 0, 1)
      const lined = clamp(
        (Math.min(EDGE_WIDTH, depth + halfPx) - Math.max(0, depth - halfPx)) * density,
        0,
        1
      )

      const inside = Math.max(0, depth)
      let light = 0

      if (rimStyle === 'along') {
        // macOS Tahoe pill: bright top/bottom specular lip + subtle diagonal corner catchlight
        const vert = Math.abs(edge.ny)
        const diagKey = Math.max(0, -(edge.nx + edge.ny) * Math.SQRT1_2)
        const diagFill = Math.max(0, (edge.nx + edge.ny) * Math.SQRT1_2)
        const directional = Math.max(Math.pow(vert, 2.2), 0.72 * Math.pow(diagKey, 1.6), 0.45 * Math.pow(diagFill, 1.8))
        const alongLine = inside / RIM_WIDTH
        const line = alongLine < 1 ? 1 - Math.pow(alongLine, 1.5) : 0
        const glow =
          GLOW_STRENGTH * Math.exp(-inside / GLOW_FALL) * Math.max(0, 1 - inside / GLOW_REACH)
        light = shine * directional * Math.max(line, glow) * cover
      } else {
        // iOS 26.1 diagonal specular rim: crisp upper-left key + softer lower-right fill
        const keyDot = Math.max(0, -(edge.nx + edge.ny) * Math.SQRT1_2)
        const fillDot = Math.max(0, (edge.nx + edge.ny) * Math.SQRT1_2)
        const ambient = 0.22
        const directional = Math.min(
          1.25,
          ambient + 0.92 * Math.pow(keyDot, 1.35) + 0.52 * Math.pow(fillDot, 1.6)
        )
        const rimWidth = RIM_WIDTH * (1 + 0.35 * Math.max(keyDot, fillDot))
        const along = inside / rimWidth
        const line = along < 1 ? 1 - Math.pow(along, 1.45) : 0
        const innerGlow = 0.16 * Math.exp(-inside / 2.0) * Math.max(0, 1 - inside / 5.5)
        light = shine * directional * Math.max(line, innerGlow) * cover
      }

      const lineAlpha = edgeAlpha * lined * (1 - clamp(light, 0, 1))
      const totalAlpha = clamp(light + lineAlpha, 0, 1)
      if (totalAlpha <= 0.002) continue

      const idx = (row * cols + col) * 4
      data[idx] = Math.round((255 * light + edgeRgb[0] * lineAlpha) / totalAlpha)
      data[idx + 1] = Math.round((255 * light + edgeRgb[1] * lineAlpha) / totalAlpha)
      data[idx + 2] = Math.round((255 * light + edgeRgb[2] * lineAlpha) / totalAlpha)
      data[idx + 3] = Math.round(totalAlpha * 255)
    }
  }

  ctx.putImageData(img, 0, 0)
  const url = canvas.toDataURL('image/png')
  if (rimCache.size > 160) rimCache.clear()
  rimCache.set(key, url)
  return url
}

interface TargetSpec {
  selector: string
  config: GlassConfig
}

const TARGET_SPECS: ReadonlyArray<TargetSpec> = [
  {
    selector: '.lc-nav-glass-bg',
    config: {
      mode: 'bar',
      rim: 'along',
      refract: true,
      interactive: false,
      dispersion: 0.055,
      intensity: 0.72
    }
  },
  {
    selector: '.back-to-top-button',
    config: {
      mode: 'dome',
      rim: 'diagonal',
      refract: true,
      interactive: true,
      dispersion: 0.08,
      intensity: 1.05
    }
  },
  {
    selector: '.vp-doc .home-search-button',
    config: {
      mode: 'bar',
      rim: 'along',
      refract: true,
      interactive: true,
      dispersion: 0.045,
      intensity: 0.65
    }
  },
  {
    selector: '.vp-doc .home-secondary-link',
    config: {
      mode: 'bevel',
      rim: 'diagonal',
      refract: true,
      interactive: true,
      dispersion: 0.04,
      intensity: 0.6
    }
  },
  {
    selector: '.vp-doc .home-stat-item',
    config: {
      mode: 'bevel',
      rim: 'diagonal',
      refract: true,
      interactive: true,
      dispersion: 0.05,
      intensity: 0.62,
      isDarkSurface: true
    }
  },
  {
    selector: '.VPMenu',
    config: {
      mode: 'bevel',
      rim: 'diagonal',
      refract: true,
      interactive: false,
      dispersion: 0.035,
      intensity: 0.45
    }
  },
  {
    selector: '.VPLocalSearchBox .shell',
    config: {
      mode: 'bevel',
      rim: 'diagonal',
      refract: false,
      interactive: false,
      dispersion: 0,
      intensity: 0
    }
  },
  {
    selector: '.vp-doc .article-tool-button, .vp-doc .article-tool-link',
    config: {
      mode: 'bevel',
      rim: 'along',
      refract: true,
      interactive: true,
      dispersion: 0.03,
      intensity: 0.45
    }
  },
  {
    selector: '.lc-hero-ppt-btn, .lc-course-stat',
    config: {
      mode: 'bevel',
      rim: 'diagonal',
      refract: true,
      interactive: true,
      dispersion: 0.045,
      intensity: 0.55,
      isDarkSurface: true
    }
  },
  {
    selector: '.vp-doc nav[aria-label="案例库年度"] a, .vp-doc .tool-category-nav a',
    config: {
      mode: 'bevel',
      rim: 'along',
      refract: false,
      interactive: true,
      dispersion: 0,
      intensity: 0
    }
  }
]

const DARK_BAND_SELECTOR =
  '.vp-doc .home-showcase, .vp-doc .home-promo-tile--dark, .lc-course-hero'

export class LiquidGlassController {
  private managed = new Map<HTMLElement, GlassConfig>()
  private resizeObserver: ResizeObserver | null = null
  private mutationObserver: MutationObserver | null = null
  private themeObserver: MutationObserver | null = null
  private pointerCleanups = new WeakMap<HTMLElement, () => void>()
  private navGlassEl: HTMLDivElement | null = null
  private scrollRaf = 0
  private scanRaf = 0
  private resizeTimers = new WeakMap<HTMLElement, number>()
  private destroyed = false

  start(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    if (prefersReducedTransparency()) return

    this.ensureNavBackdropLayer()

    this.resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement
        const prev = this.resizeTimers.get(el)
        if (prev) window.clearTimeout(prev)
        const timer = window.setTimeout(() => {
          this.resizeTimers.delete(el)
          if (!this.destroyed && el.isConnected) this.applyTo(el)
        }, 60)
        this.resizeTimers.set(el, timer)
      }
    })

    this.mutationObserver = new MutationObserver(() => {
      this.scheduleScan()
    })
    this.mutationObserver.observe(document.body, {
      childList: true,
      subtree: true
    })

    this.themeObserver = new MutationObserver(() => {
      this.refreshAll()
      this.updateNavOverDark()
    })
    this.themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class']
    })

    window.addEventListener('scroll', this.onScroll, { passive: true })
    window.addEventListener('resize', this.onScroll, { passive: true })

    this.scan()
    this.updateNavOverDark()
  }

  /**
   * Injects an isolated backdrop element as the first child of `.VPNavBar` so that
   * `.VPNavBar` itself never creates a CSS Backdrop Root that would break `.VPMenu`
   * dropdown glass below it.
   */
  private ensureNavBackdropLayer(): void {
    const navBar = document.querySelector<HTMLElement>('.VPNavBar')
    if (!navBar) return
    let layer = navBar.querySelector<HTMLDivElement>(':scope > .lc-nav-glass-bg')
    if (!layer) {
      layer = document.createElement('div')
      layer.className = 'lc-nav-glass-bg'
      layer.setAttribute('aria-hidden', 'true')
      navBar.prepend(layer)
    }
    navBar.setAttribute('data-lg-nav-ready', '')
    this.navGlassEl = layer
  }

  scheduleScan(): void {
    if (this.destroyed || this.scanRaf) return
    this.scanRaf = window.requestAnimationFrame(() => {
      this.scanRaf = 0
      if (!this.destroyed) {
        this.ensureNavBackdropLayer()
        this.scan()
        this.updateNavOverDark()
      }
    })
  }

  scan(): void {
    if (this.destroyed || prefersReducedTransparency()) return

    // Prune disconnected elements
    for (const el of [...this.managed.keys()]) {
      if (!el.isConnected) {
        this.detach(el)
      }
    }

    for (const { selector, config } of TARGET_SPECS) {
      const elements = document.querySelectorAll<HTMLElement>(selector)
      for (const el of elements) {
        if (!this.managed.has(el)) {
          this.managed.set(el, config)
          el.setAttribute('data-lc-glass', config.mode)
          if (config.interactive) {
            el.setAttribute('data-lc-glass-interactive', '')
            this.attachPointerSheen(el)
          }
          this.resizeObserver?.observe(el)
          this.applyTo(el)
        }
      }
    }
  }

  refreshAll(): void {
    if (this.destroyed) return
    for (const el of this.managed.keys()) {
      if (el.isConnected) this.applyTo(el)
    }
  }

  private isPageDark(): boolean {
    return document.documentElement.classList.contains('dark')
  }

  private applyTo(el: HTMLElement): void {
    const config = this.managed.get(el)
    if (!config) return
    const shape = readShape(el)
    if (!shape) return

    const navBar = el.closest<HTMLElement>('.VPNavBar')
    const overDark = navBar?.hasAttribute('data-lg-over-dark') ?? false
    const darkAppearance = this.isPageDark() || Boolean(config.isDarkSurface) || overDark

    const rimUrl = ensureRimUrl(shape, config.rim, darkAppearance)
    if (rimUrl) {
      el.style.setProperty('--lc-lg-rim', `url("${rimUrl}")`)
      el.setAttribute('data-lc-rim-ready', '')
    }

    const filterId = ensureDisplacementFilter(shape, config)
    if (filterId) {
      el.style.setProperty('--lc-lg-refract', `url("#${filterId}")`)
      el.setAttribute('data-lc-refract-ready', '')
    } else {
      el.style.removeProperty('--lc-lg-refract')
      el.removeAttribute('data-lc-refract-ready')
    }
  }

  private attachPointerSheen(el: HTMLElement): void {
    if (prefersReducedMotion()) return
    let raf = 0
    let lastX = 50
    let lastY = 50

    const onMove = (event: PointerEvent) => {
      const rect = el.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      lastX = ((event.clientX - rect.left) / rect.width) * 100
      lastY = ((event.clientY - rect.top) / rect.height) * 100
      if (!raf) {
        raf = window.requestAnimationFrame(() => {
          raf = 0
          el.style.setProperty('--lg-x', `${lastX.toFixed(1)}%`)
          el.style.setProperty('--lg-y', `${lastY.toFixed(1)}%`)
        })
      }
    }

    const onDown = () => el.setAttribute('data-lg-pressed', '')
    const onUp = () => el.removeAttribute('data-lg-pressed')

    el.addEventListener('pointermove', onMove, { passive: true })
    el.addEventListener('pointerdown', onDown, { passive: true })
    el.addEventListener('pointerup', onUp, { passive: true })
    el.addEventListener('pointerleave', onUp, { passive: true })
    el.addEventListener('pointercancel', onUp, { passive: true })

    this.pointerCleanups.set(el, () => {
      if (raf) window.cancelAnimationFrame(raf)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointerleave', onUp)
      el.removeEventListener('pointercancel', onUp)
    })
  }

  private onScroll = (): void => {
    if (this.scrollRaf || this.destroyed) return
    this.scrollRaf = window.requestAnimationFrame(() => {
      this.scrollRaf = 0
      this.updateNavOverDark()
    })
  }

  /**
   * Adaptive iOS 26 / macOS Tahoe luminance switching:
   * When the floating Liquid Glass nav pill glides over a full-bleed dark band
   * in Light Mode, shift it cleanly to dark obsidian glass with luminous white text.
   */
  private updateNavOverDark(): void {
    const navBar = document.querySelector<HTMLElement>('.VPNavBar')
    if (!navBar) return

    const isScrolled = window.scrollY > 12
    navBar.toggleAttribute('data-lg-scrolled', isScrolled)

    if (this.isPageDark()) {
      if (navBar.hasAttribute('data-lg-over-dark')) {
        navBar.removeAttribute('data-lg-over-dark')
      }
      return
    }

    const navRect = navBar.getBoundingClientRect()
    const probeY = navRect.top + navRect.height * 0.5
    const darkBands = document.querySelectorAll<HTMLElement>(DARK_BAND_SELECTOR)
    let overDark = false

    for (const band of darkBands) {
      const rect = band.getBoundingClientRect()
      // Only switch to dark adaptive glass if the dark band spans most of the navbar width
      const wideEnough = rect.width >= navRect.width * 0.65
      if (wideEnough && rect.top <= probeY && rect.bottom >= probeY) {
        overDark = true
        break
      }
    }

    const wasOverDark = navBar.hasAttribute('data-lg-over-dark')
    if (overDark !== wasOverDark) {
      navBar.toggleAttribute('data-lg-over-dark', overDark)
      if (this.navGlassEl) this.applyTo(this.navGlassEl)
      for (const menu of navBar.querySelectorAll<HTMLElement>('.VPMenu')) {
        if (this.managed.has(menu)) this.applyTo(menu)
      }
    }
  }

  private detach(el: HTMLElement): void {
    this.resizeObserver?.unobserve(el)
    this.pointerCleanups.get(el)?.()
    this.pointerCleanups.delete(el)
    this.managed.delete(el)
  }

  destroy(): void {
    this.destroyed = true
    if (this.scrollRaf) window.cancelAnimationFrame(this.scrollRaf)
    if (this.scanRaf) window.cancelAnimationFrame(this.scanRaf)
    window.removeEventListener('scroll', this.onScroll)
    window.removeEventListener('resize', this.onScroll)
    this.resizeObserver?.disconnect()
    this.mutationObserver?.disconnect()
    this.themeObserver?.disconnect()
    for (const el of [...this.managed.keys()]) {
      this.detach(el)
    }
  }
}
